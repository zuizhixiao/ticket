package contentsecurity

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestContainsRisk(t *testing.T) {
	tests := []struct {
		name    string
		payload string
		want    bool
	}{
		{
			name:    "review flag",
			payload: `[{"review":true}]`,
			want:    true,
		},
		{
			name:    "risky prediction",
			payload: `[{"predicts":[{"target":"spam","probability":0.92}]}]`,
			want:    true,
		},
		{
			name:    "safe prediction",
			payload: `[{"predicts":[{"target":"normal","probability":0.99}],"review":false}]`,
			want:    false,
		},
		{
			name:    "block decision",
			payload: `{"suggestion":"block"}`,
			want:    true,
		},
		{
			name:    "text detect hit",
			payload: `{"data":[{"code":0,"predicts":[{"hit":true,"model_name":"short_content_antidirt"}]}]}`,
			want:    true,
		},
		{
			name:    "image detect v2 hit",
			payload: `{"error":0,"predicts":[{"model_name":"porn","hit":true}]}`,
			want:    true,
		},
		{
			name:    "image detect v2 pass",
			payload: `{"error":0,"message":"image censor success","predicts":[{"model_name":"porn","hit":false}]}`,
			want:    false,
		},
		{
			name:    "pass decision",
			payload: `{"suggestion":"pass","review":false}`,
			want:    false,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got := containsRisk(json.RawMessage(test.payload))
			if got != test.want {
				t.Fatalf("containsRisk() = %v, want %v", got, test.want)
			}
		})
	}
}

func TestCheckImageDataUsesInlineImage(t *testing.T) {
	imageCheck := make(chan string, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/token" {
			_, _ = w.Write([]byte(`{"err_no":0,"data":{"access_token":"test-token","expires_in":7200}}`))
			return
		}
		var payload struct {
			ImageData string `json:"image_data"`
			Image     string `json:"image"`
		}
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		if payload.Image != "" {
			http.Error(w, "unexpected image URL", http.StatusBadRequest)
			return
		}
		imageCheck <- payload.ImageData
		_, _ = w.Write([]byte(`{"error":0,"message":"ok","predicts":[{"model_name":"porn","hit":false}]}`))
	}))
	defer server.Close()

	client := &Client{
		appID:              "app-id",
		appSecret:          "app-secret",
		tokenEndpoint:      server.URL + "/token",
		imageCheckEndpoint: server.URL + "/image",
		httpClient:         server.Client(),
	}
	imageData := []byte("small-jpeg")
	risky, err := client.CheckImageData(context.Background(), imageData)
	if err != nil {
		t.Fatal(err)
	}
	if risky {
		t.Fatal("CheckImageData() classified safe image as risky")
	}
	if got := <-imageCheck; got != base64.StdEncoding.EncodeToString(imageData) {
		t.Fatalf("image_data = %q", got)
	}
}
