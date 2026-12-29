package contentsecurity

import (
	"encoding/json"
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
