// Tide's Chrome native host accepts only a release version. It never executes
// downloaded programs, and only replaces its own adjacent extension directory.
package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	repo   = "daily233/Tide-Video-Downloader"
	marker = "com.daily233.tide"
	maxZip = 16 << 20
)

var versionRE = regexp.MustCompile(`^(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})$`)
var checksumRE = regexp.MustCompile("^[a-f0-9]{64}$")
var filenameRE = regexp.MustCompile(`^(vendor/)?[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(js|mjs|html|css|png|json|txt|md)$`)
var badPackage = errors.New("更新包校验失败，未安装")
var badNetwork = errors.New("无法读取 GitHub 发布附件，请检查网络或打开 GitHub 发布页")
var badInstall = errors.New("无法更新扩展目录，请检查文件占用或使用安装助手")
var client = &http.Client{Timeout: 35 * time.Second, CheckRedirect: func(req *http.Request, via []*http.Request) error {
	h := req.URL.Host
	if len(via) > 5 || req.URL.Scheme != "https" || !(h == "github.com" || h == "release-assets.githubusercontent.com" || h == "objects.githubusercontent.com") {
		return badNetwork
	}
	return nil
}}

func fetch(url string, limit int64, requireLength bool) ([]byte, error) {
	res, err := client.Get(url)
	if err != nil {
		return nil, badNetwork
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, badNetwork
	}
	if res.ContentLength > limit || (requireLength && res.ContentLength <= 0) {
		return nil, badPackage
	}
	b, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || int64(len(b)) > limit || (requireLength && int64(len(b)) != res.ContentLength) {
		return nil, badNetwork
	}
	return b, nil
}

type release struct {
	Tag        string `json:"tag_name"`
	Draft      bool
	Prerelease bool
	Assets     []struct {
		Name, Digest string
		Size         int
	}
}

// Resolve metadata independently of the extension. The fallback always reads
// the latest release, never a checksum or URL supplied by a caller.
func packageInfo(version, name string) (string, int, error) {
	raw, err := fetch("https://api.github.com/repos/"+repo+"/releases/latest", 2<<20, false)
	if errors.Is(err, badNetwork) {
		sums, err := fetch("https://github.com/"+repo+"/releases/latest/download/SHA256SUMS.txt", 8192, false)
		if err != nil {
			return "", 0, err
		}
		var digest string
		for _, line := range strings.Split(strings.ReplaceAll(string(sums), "\r\n", "\n"), "\n") {
			if !strings.HasSuffix(line, "-Chrome.zip") {
				continue
			}
			hash, file, ok := strings.Cut(line, "  ")
			if !ok || file != name || digest != "" || !checksumRE.MatchString(hash) {
				return "", 0, badPackage
			}
			digest = "sha256:" + hash
		}
		if digest == "" {
			return "", 0, badPackage
		}
		// Check the attachment's Content-Length when no API size is available.
		return digest, 0, nil
	}
	if err != nil {
		return "", 0, err
	}
	var r release
	if json.Unmarshal(raw, &r) != nil || r.Draft || r.Prerelease || r.Tag != "v"+version {
		return "", 0, badPackage
	}
	for _, a := range r.Assets {
		if a.Name == name && a.Size > 0 && a.Size <= maxZip && len(a.Digest) == 71 {
			return a.Digest, a.Size, nil
		}
	}
	return "", 0, badPackage
}

func getPackage(version string) ([]byte, error) {
	if !versionRE.MatchString(version) {
		return nil, badPackage
	}
	name := "Tide-Video-Downloader-" + version + "-Chrome.zip"
	digest, size, err := packageInfo(version, name)
	if err != nil {
		return nil, err
	}
	b, err := fetch("https://github.com/"+repo+"/releases/download/v"+version+"/"+name, maxZip, size == 0)
	if err != nil {
		return nil, err
	}
	if (size != 0 && len(b) != size) || fmt.Sprintf("sha256:%x", sha256.Sum256(b)) != digest {
		return nil, badPackage
	}
	return b, nil
}

func newer(next, old string) bool {
	if !versionRE.MatchString(next) || !versionRE.MatchString(old) {
		return false
	}
	parts := strings.Split(old, ".")
	for i, p := range strings.Split(next, ".") {
		a, _ := strconv.Atoi(p)
		b, _ := strconv.Atoi(parts[i])
		if a != b {
			return a > b
		}
	}
	return false
}

type manifest struct {
	Name, Key, Version string
	MV                 int `json:"manifest_version"`
	Permissions        []string
	Hosts              []string `json:"host_permissions"`
}

func readManifest(dir string) (manifest, error) {
	var m manifest
	raw, err := os.ReadFile(filepath.Join(dir, "manifest.json"))
	if err != nil || json.Unmarshal(raw, &m) != nil || m.MV != 3 || m.Key == "" || m.Name != "潮汐 · 视频下载助手" {
		return m, badPackage
	}
	return m, nil
}
func managed(dir string) bool {
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return false
	}
	data, err := os.ReadFile(filepath.Join(dir, "installed.json"))
	var meta struct{ Host string }
	return err == nil && json.Unmarshal(data, &meta) == nil && meta.Host == marker
}
func stage(dir string, b []byte, m manifest, version string) error {
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil || len(z.File) > 300 {
		return badPackage
	}
	seen := map[string]bool{}
	budget := int64(48 << 20)
	for _, f := range z.File {
		name := strings.ToLower(f.Name)
		if !filenameRE.MatchString(f.Name) || !filepath.IsLocal(f.Name) || !f.Mode().IsRegular() || seen[name] || f.UncompressedSize64 > uint64(budget) {
			return badPackage
		}
		seen[name] = true
		if name == "installed.json" {
			continue
		}
		reader, err := f.Open()
		if err != nil {
			return badPackage
		}
		data, err := io.ReadAll(io.LimitReader(reader, budget+1))
		reader.Close()
		budget -= int64(len(data))
		if err != nil || budget < 0 {
			return badPackage
		}
		path := filepath.Join(dir, filepath.FromSlash(f.Name))
		if os.MkdirAll(filepath.Dir(path), 0700) != nil || os.WriteFile(path, data, 0600) != nil {
			return badInstall
		}
	}
	for _, file := range []string{"manifest.json", "background.js", "popup.html", "settings.html", "manager.html", "updates.js"} {
		if !seen[file] {
			return badPackage
		}
	}
	next, err := readManifest(dir)
	if err != nil || next.Key != m.Key || next.Version != version {
		return badPackage
	}
	for _, group := range [][2][]string{{m.Permissions, next.Permissions}, {m.Hosts, next.Hosts}} {
		allowed := map[string]bool{}
		for _, v := range group[0] {
			allowed[v] = true
		}
		for _, v := range group[1] {
			if !allowed[v] {
				return errors.New("新版本需要额外权限，请运行新版安装助手")
			}
		}
	}
	if os.WriteFile(filepath.Join(dir, "installed.json"), []byte(`{"host":"com.daily233.tide"}`), 0600) != nil {
		return badInstall
	}
	return nil
}

func install(root, version string, download func(string) ([]byte, error)) error {
	live := filepath.Join(root, "Tide")
	backup := filepath.Join(root, "Tide.previous")
	if !managed(live) {
		return badInstall
	}
	m, err := readManifest(live)
	if err != nil {
		return badInstall
	}
	if m.Version == version {
		return nil
	} // already installed, awaiting Chrome reload
	if !newer(version, m.Version) {
		return badPackage
	}
	data, err := download(version)
	if err != nil {
		return err
	}
	tmp, err := os.MkdirTemp(root, "Tide-stage-")
	if err != nil {
		return badInstall
	}
	defer os.RemoveAll(tmp)
	if err = stage(tmp, data, m, version); err != nil {
		return err
	}
	// Serialize the brief swap across Chrome profiles; never move a newer build back.
	lock := filepath.Join(root, ".swap")
	if os.Mkdir(lock, 0700) != nil {
		return badInstall
	}
	defer os.Remove(lock)
	now, err := readManifest(live)
	if err != nil || now.Version != m.Version {
		return badInstall
	}
	if _, err = os.Lstat(backup); !os.IsNotExist(err) {
		if !managed(backup) || os.RemoveAll(backup) != nil {
			return badInstall
		}
	}
	if os.Rename(live, backup) != nil {
		return badInstall
	}
	if os.Rename(tmp, live) != nil {
		if os.Rename(backup, live) != nil {
			return errors.New("请关闭 Chrome 并将 Tide.previous 改回 Tide")
		}
		return badInstall
	}
	return nil
}

func serve(in io.Reader, out io.Writer, root string) {
	var n uint32
	if binary.Read(in, binary.LittleEndian, &n) != nil || n == 0 || n > 1024 {
		return
	}
	b := make([]byte, n)
	var req struct{ Action, Version string }
	if _, err := io.ReadFull(in, b); err != nil || json.Unmarshal(b, &req) != nil || req.Action != "install" || !versionRE.MatchString(req.Version) {
		return
	}
	reply := map[string]string{"version": req.Version}
	if err := install(root, req.Version, getPackage); err != nil {
		reply = map[string]string{"error": err.Error()}
	}
	b, _ = json.Marshal(reply)
	binary.Write(out, binary.LittleEndian, uint32(len(b)))
	out.Write(b)
}
func main() {
	exe, err := os.Executable()
	if err != nil || len(os.Args) < 2 || os.Args[1] != origin {
		return
	}
	serve(os.Stdin, os.Stdout, filepath.Dir(exe))
}
