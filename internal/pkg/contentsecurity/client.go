// Package contentsecurity 封装抖音小程序服务端内容安全检测。
package contentsecurity

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

const (
	tokenURL      = "https://developer.toutiao.com/api/apps/v2/token"
	textCheckURL  = "https://developer.toutiao.com/api/v2/tags/text/antidirt"
	imageCheckURL = "https://developer.toutiao.com/api/apps/censor/image"
	maxBodyBytes  = 2 << 20
)

// Client 使用小程序凭据调用抖音内容安全服务。
type Client struct {
	appID              string
	appSecret          string
	tokenEndpoint      string
	textCheckEndpoint  string
	imageCheckEndpoint string
	httpClient         *http.Client

	mu       sync.Mutex
	token    string
	expireAt time.Time
}

type tokenResponse struct {
	ErrNo   int    `json:"err_no"`
	ErrTips string `json:"err_tips"`
	Data    struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int64  `json:"expires_in"`
	} `json:"data"`
}

type checkResponse struct {
	ErrNo    int             `json:"err_no"`
	ErrTips  string          `json:"err_tips"`
	Error    int             `json:"error"`
	Code     int             `json:"code"`
	Message  string          `json:"message"`
	Data     json.RawMessage `json:"data"`
	Predicts json.RawMessage `json:"predicts"`
}

// New 创建内容安全客户端。
func New(appID, appSecret string) *Client {
	return &Client{
		appID:              appID,
		appSecret:          appSecret,
		tokenEndpoint:      tokenURL,
		textCheckEndpoint:  textCheckURL,
		imageCheckEndpoint: imageCheckURL,
		httpClient:         &http.Client{Timeout: 12 * time.Second},
	}
}

// Enabled 表示是否已配置调用凭据。
func (c *Client) Enabled() bool {
	return c != nil && c.appID != "" && c.appSecret != ""
}

// CheckText 检测文本是否包含风险内容。
func (c *Client) CheckText(ctx context.Context, text string) (bool, error) {
	return c.check(ctx, c.textCheckEndpoint, true, func(_ string) any {
		return map[string]any{
			"tasks": []map[string]string{{"content": text}},
		}
	})
}

// CheckImageData 提交图片数据检测，避免内容安全平台回源下载对象存储地址。
func (c *Client) CheckImageData(ctx context.Context, imageData []byte) (bool, error) {
	return c.check(ctx, c.imageCheckEndpoint, false, func(token string) any {
		return map[string]any{
			"app_id":       c.appID,
			"access_token": token,
			"image_data":   base64.StdEncoding.EncodeToString(imageData),
		}
	})
}

func (c *Client) check(
	ctx context.Context,
	endpoint string,
	useTokenHeader bool,
	buildPayload func(token string) any,
) (bool, error) {
	if !c.Enabled() {
		return false, errors.New("抖音内容安全凭据未配置")
	}

	for attempt := 0; attempt < 2; attempt++ {
		token, err := c.getToken(ctx)
		if err != nil {
			return false, err
		}
		body, err := json.Marshal(buildPayload(token))
		if err != nil {
			return false, err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
		if err != nil {
			return false, err
		}
		req.Header.Set("Content-Type", "application/json")
		if useTokenHeader {
			req.Header.Set("X-Token", token)
		}

		resp, err := c.httpClient.Do(req)
		if err != nil {
			return false, err
		}
		raw, readErr := io.ReadAll(io.LimitReader(resp.Body, maxBodyBytes))
		resp.Body.Close()
		if readErr != nil {
			return false, readErr
		}
		if resp.StatusCode == http.StatusUnauthorized && attempt == 0 {
			c.invalidateToken(token)
			continue
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return false, fmt.Errorf("内容安全接口 HTTP %d: %s", resp.StatusCode, responseMessage(raw))
		}

		var result checkResponse
		if err := json.Unmarshal(raw, &result); err != nil {
			return false, err
		}
		if (result.Code == http.StatusUnauthorized || result.Error == 2) && attempt == 0 {
			c.invalidateToken(token)
			continue
		}
		if result.ErrNo != 0 || result.Error != 0 || result.Code != 0 {
			message := result.Message
			if message == "" {
				message = result.ErrTips
			}
			if message == "" {
				message = "内容安全检测失败"
			}
			return false, errors.New(message)
		}
		hasData := len(result.Data) > 0 && string(result.Data) != "null"
		hasPredicts := len(result.Predicts) > 0 && string(result.Predicts) != "null"
		if !hasData && !hasPredicts {
			return false, errors.New("内容安全接口未返回检测结果")
		}
		return (hasData && containsRisk(result.Data)) || (hasPredicts && containsRisk(result.Predicts)), nil
	}
	return false, errors.New("内容安全接口鉴权失败")
}

func responseMessage(raw []byte) string {
	var payload struct {
		Message string `json:"message"`
		ErrTips string `json:"err_tips"`
		ErrMsg  string `json:"err_msg"`
	}
	if json.Unmarshal(raw, &payload) == nil {
		if payload.Message != "" {
			return payload.Message
		}
		if payload.ErrTips != "" {
			return payload.ErrTips
		}
		if payload.ErrMsg != "" {
			return payload.ErrMsg
		}
	}
	trimmed := strings.TrimSpace(string(raw))
	if len(trimmed) > 300 {
		trimmed = trimmed[:300]
	}
	return trimmed
}

func (c *Client) getToken(ctx context.Context) (string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.token != "" && time.Now().Before(c.expireAt.Add(-5*time.Minute)) {
		return c.token, nil
	}

	payload, err := json.Marshal(map[string]string{
		"appid":      c.appID,
		"secret":     c.appSecret,
		"grant_type": "client_credential",
	})
	if err != nil {
		return "", err
	}
	endpoint := c.tokenEndpoint
	if endpoint == "" {
		endpoint = tokenURL
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	raw, readErr := io.ReadAll(io.LimitReader(resp.Body, maxBodyBytes))
	resp.Body.Close()
	if readErr != nil {
		return "", readErr
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("内容安全令牌接口 HTTP %d", resp.StatusCode)
	}

	var result tokenResponse
	if err := json.Unmarshal(raw, &result); err != nil {
		return "", err
	}
	if result.ErrNo != 0 || result.Data.AccessToken == "" {
		if result.ErrTips == "" {
			result.ErrTips = "获取内容安全令牌失败"
		}
		return "", errors.New(result.ErrTips)
	}
	ttl := time.Duration(result.Data.ExpiresIn) * time.Second
	if ttl <= 0 {
		ttl = 2 * time.Hour
	}
	c.token = result.Data.AccessToken
	c.expireAt = time.Now().Add(ttl)
	return c.token, nil
}

func (c *Client) invalidateToken(token string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.token == token {
		c.token = ""
		c.expireAt = time.Time{}
	}
}

func containsRisk(raw json.RawMessage) bool {
	var value any
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if err := decoder.Decode(&value); err != nil {
		return false
	}
	return walkRisk(value)
}

func walkRisk(value any) bool {
	switch current := value.(type) {
	case []any:
		for _, item := range current {
			if walkRisk(item) {
				return true
			}
		}
	case map[string]any:
		for key, raw := range current {
			normalizedKey := strings.ToLower(key)
			if flag, ok := raw.(bool); ok {
				switch normalizedKey {
				case "review", "need_review", "risky", "blocked", "hit":
					if flag {
						return true
					}
				}
			}
			if text, ok := raw.(string); ok {
				switch normalizedKey {
				case "suggestion", "decision", "result", "conclusion":
					if isUnsafeLabel(text) {
						return true
					}
				}
			}
			_ = raw
		}

		target := stringField(current, "target", "label", "category")
		probability, hasProbability := numberField(current, "probability", "score", "confidence")
		if target != "" && hasProbability && probability >= 0.5 && !isSafeLabel(target) {
			return true
		}
		for _, raw := range current {
			if walkRisk(raw) {
				return true
			}
		}
	}
	return false
}

func stringField(current map[string]any, keys ...string) string {
	for _, key := range keys {
		if value, ok := current[key].(string); ok {
			return strings.ToLower(strings.TrimSpace(value))
		}
	}
	return ""
}

func numberField(current map[string]any, keys ...string) (float64, bool) {
	for _, key := range keys {
		switch value := current[key].(type) {
		case json.Number:
			number, err := value.Float64()
			return number, err == nil
		case float64:
			return value, true
		}
	}
	return 0, false
}

func isUnsafeLabel(value string) bool {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "block", "blocked", "reject", "rejected", "risky", "risk", "unsafe", "deny", "denied", "review", "manual_review", "2", "3":
		return true
	default:
		return false
	}
}

func isSafeLabel(value string) bool {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "", "normal", "pass", "passed", "safe", "clean", "ok", "0", "1":
		return true
	default:
		return false
	}
}
