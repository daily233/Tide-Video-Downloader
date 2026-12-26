package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type transport func(*http.Request) (*http.Response, error)

func (t transport) RoundTrip(r *http.Request) (*http.Response, error) { return t(r) }
func TestUpdate(t *testing.T) {
	if !newer("2.10.0", "2.9.0") || newer("1.0.1", "1.1.0") || newer("2.3.0-dev", "2.2.0") {
		t.Fatal("version comparison")
	}
	root := t.TempDir()
	live := filepath.Join(root, "Tide")
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	must(os.Mkdir(live, 0700))
	raw, err := os.ReadFile("../Tide/manifest.json")
	must(err)
	m, err := readManifest("../Tide")
	must(err)
	old := strings.Replace(string(raw), m.Version, "1.0.0", 1)
	must(os.WriteFile(filepath.Join(live, "manifest.json"), []byte(old), 0600))
	must(os.WriteFile(filepath.Join(live, "installed.json"), []byte(`{"host":"com.daily233.tide"}`), 0600))
	pack := func(manifest string, extra string) []byte {
		var buf bytes.Buffer
		z := zip.NewWriter(&buf)
		for _, file := range []string{"manifest.json", "background.js", "settings.html", "popup.html", "manager.html", "updates.js", "vendor/example.js", extra} {
			if file == "" {
				continue
			}
			w, e := z.Create(file)
			must(e)
			if file == "manifest.json" {
				_, e = w.Write([]byte(manifest))
				must(e)
			}
		}
		must(z.Close())
		return buf.Bytes()
	}
	for _, bad := range [][]byte{pack(string(raw), "../escape.js"), pack(string(raw), "evil.exe"), pack(string(raw), "popup.html"), pack(strings.Replace(string(raw), "alarms", "debugger", 1), ""), pack(old, ""), []byte("broken")} {
		if install(root, m.Version, func(string) ([]byte, error) { return bad, nil }) == nil {
			t.Fatal("accepted invalid package")
		}
		check, e := readManifest(live)
		must(e)
		if check.Version != "1.0.0" {
			t.Fatal("unexpected change")
		}
	}
	data := pack(string(raw), "")
	digest := "sha256:" + strings.Repeat("0", 64)
	saved := client.Transport
	defer func() { client.Transport = saved }()
	client.Transport = transport(func(r *http.Request) (*http.Response, error) {
		response := data
		if r.URL.Host == "api.github.com" {
			response = []byte(fmt.Sprintf(`{"tag_name":"v%s","assets":[{"name":"Tide-Video-Downloader-%s-Chrome.zip","size":%d,"digest":"%s"}]}`, m.Version, m.Version, len(data), digest))
		} else if r.URL.Host != "github.com" {
			t.Fatal("unexpected host")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(response))}, nil
	})
	if err := install(root, m.Version, getPackage); err == nil {
		t.Fatal("ignored hash mismatch")
	}
	digest = fmt.Sprintf("sha256:%x", sha256.Sum256(data))
	var in, out bytes.Buffer
	msg := []byte(fmt.Sprintf(`{"action":"install","version":"%s"}`, m.Version))
	must(binary.Write(&in, binary.LittleEndian, uint32(len(msg))))
	in.Write(msg)
	serve(&in, &out, root)
	var n uint32
	must(binary.Read(&out, binary.LittleEndian, &n))
	var result map[string]string
	must(json.Unmarshal(out.Bytes(), &result))
	if n != uint32(out.Len()) || result["version"] != m.Version || !managed(live) {
		t.Fatal(result)
	}
	last, e := readManifest(filepath.Join(root, "Tide.previous"))
	must(e)
	if last.Version != "1.0.0" {
		t.Fatal("backup not preserved")
	}
	if install(root, "1.0.0", getPackage) == nil {
		t.Fatal("downgrade accepted")
	}
}

func TestReleaseFallback(t *testing.T) {
	saved := client.Transport
	defer func() { client.Transport = saved }()
	const version = "2.3.1"
	const name = "Tide-Video-Downloader-" + version + "-Chrome.zip"
	body := []byte("test update")
	entry := fmt.Sprintf("%x  %s\r\n", sha256.Sum256(body), name)
	for _, tc := range []struct {
		title  string
		status int
		sums   string
		wantOK bool
	}{
		{"forbidden", 403, entry, true},
		{"limited", 429, entry, true},
		{"outage", 503, entry, true},
		{"invalid metadata", 200, entry, false},
		{"ambiguous", 403, entry + entry, false},
		{"wrong version", 403, strings.Replace(entry, version, "9.9.9", 1), false},
		{"invalid hash", 403, strings.Repeat("0", 64) + "  " + name, false},
		{"empty response", 403, "", false},
	} {
		t.Run(tc.title, func(t *testing.T) {
			client.Transport = transport(func(r *http.Request) (*http.Response, error) {
				status, data := 200, body
				switch r.URL.String() {
				case "https://api.github.com/repos/" + repo + "/releases/latest":
					status, data = tc.status, []byte("{}")
				case "https://github.com/" + repo + "/releases/latest/download/SHA256SUMS.txt":
					if tc.status == 200 {
						t.Fatal("invalid metadata must not trigger fallback")
					}
					data = []byte(tc.sums)
				case "https://github.com/" + repo + "/releases/download/v" + version + "/" + name:
				default:
					t.Fatal("unexpected endpoint", r.URL)
				}
				return &http.Response{StatusCode: status, Body: io.NopCloser(bytes.NewReader(data)), ContentLength: int64(len(data))}, nil
			})
			got, err := getPackage(version)
			if (err == nil) != tc.wantOK || (tc.wantOK && !bytes.Equal(got, body)) {
				t.Fatal(err)
			}
		})
	}
}

// Opt in to checking the published ZIP via the real release attachment endpoint.
func TestPublishedFallback(t *testing.T) {
	version := os.Getenv("TIDE_TEST_RELEASE")
	if version == "" {
		t.Skip("requires published release")
	}
	saved := client.Transport
	defer func() { client.Transport = saved }()
	client.Transport = transport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host == "api.github.com" {
			return &http.Response{StatusCode: 403, Body: http.NoBody}, nil
		}
		return http.DefaultTransport.RoundTrip(r)
	})
	data, err := getPackage(version)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := zip.NewReader(bytes.NewReader(data), int64(len(data))); err != nil {
		t.Fatal(err)
	}
}
