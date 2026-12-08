// Package douyin 封装抖音小程序服务端登录凭证校验。
package douyin

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"
)

const code2SessionURL = "https://developer.toutiao.com/api/apps/v2/jscode2session"

// Session 是抖音 code2session 返回的会话信息。
type Session struct {
	OpenID          string `json:"openid"`
	AnonymousOpenID string `json:"anonymous_openid"`
	SessionKey      string `json:"session_key"`
	UnionID         string `json:"unionid"`
}

type code2SessionResponse struct {
	ErrNo   int     `json:"err_no"`
	ErrTips string  `json:"err_tips"`
	Data    Session `json:"data"`
}

// ExchangeCode 在服务端用 tt.login 返回的临时 code 换取用户身份。
func ExchangeCode(ctx context.Context, appID, appSecret, code string) (*Session, error) {
	if appID == "" || appSecret == "" {
		return nil, errors.New("抖音小程序尚未配置")
	}
	if code == "" {
		return nil, errors.New("抖音登录凭证为空")
	}

	body, err := json.Marshal(map[string]string{
		"appid":  appID,
		"secret": appSecret,
		"code":   code,
	})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, code2SessionURL, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("抖音登录接口 HTTP %d", resp.StatusCode)
	}

	var result code2SessionResponse
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}
	if result.ErrNo != 0 {
		if result.ErrTips == "" {
			result.ErrTips = "抖音登录失败"
		}
		return nil, errors.New(result.ErrTips)
	}
	if result.Data.OpenID == "" {
		return nil, errors.New("抖音登录未返回 openid")
	}
	return &result.Data, nil
}
