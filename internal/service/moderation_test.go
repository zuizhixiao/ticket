package service

import "testing"

func TestLocallyRisky(t *testing.T) {
	tests := []struct {
		text string
		want bool
	}{
		{text: "流浪地球", want: false},
		{text: "加 微 信 领 福 利", want: true},
		{text: "联系 13800138000", want: true},
		{text: "访问 www.example.com", want: true},
		{text: "代 开 发 票", want: true},
	}

	for _, test := range tests {
		if got := locallyRisky(test.text); got != test.want {
			t.Errorf("locallyRisky(%q) = %v, want %v", test.text, got, test.want)
		}
	}
}
