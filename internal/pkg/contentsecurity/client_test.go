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
