package service

import (
	"context"
	"errors"
	"log"
	"os"
	"regexp"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"

	"ticket/internal/config"
	"ticket/internal/pkg/contentsecurity"
)

var (
	ErrTextRisk              = errors.New("文字存在风险，请重新上传")
	ErrImageRisk             = errors.New("图片存在风险，请重新上传")
	ErrModerationUnavailable = errors.New("内容审核服务暂不可用，请稍后重试")
)

var (
	moderationMu       sync.Mutex
	moderationClient   *contentsecurity.Client
	moderationClientID string
	moderationSecret   string
)

var defaultRiskWords = []string{
	"办理证件",
	"出售枪支",
	"代开发票",
	"赌博网站",
	"博彩平台",
	"色情直播",
	"成人视频",
	"裸聊",
	"毒品交易",
	"冰毒",
	"海洛因",
	"迷药",
	"催情药",
	"刷单返利",
	"兼职刷单",
	"杀猪盘",
	"代办银行卡",
	"出售身份证",
	"加微信",
	"加v",
	"薇信",
	"vx",
	"qq群",
	"telegram",
	"电报群",
}

var (
	urlPattern   = regexp.MustCompile(`(?i)(https?://|www\.|[a-z0-9-]+\.(?:com|cn|net|org)(?:/|\b))`)
	phonePattern = regexp.MustCompile(`1[3-9]\d{9}`)
)

// TextField 是待审核的单个票面文字字段。
type TextField struct {
	Name  string
	Value string
}

// CheckTextFields 批量检测字段，正常内容只调用一次平台接口。
func CheckTextFields(fields []TextField) (string, error) {
	parts := make([]string, 0, len(fields))
	for _, field := range fields {
		value := strings.TrimSpace(field.Value)
		if value == "" {
			continue
		}
		if locallyRisky(value) {
			return field.Name, ErrTextRisk
		}
		parts = append(parts, value)
	}
	if len(parts) == 0 {
		return "", nil
	}
	risky, err := checkRemoteText(strings.Join(parts, "\n"))
	if err != nil || !risky {
		return "", err
	}
	for _, field := range fields {
		value := strings.TrimSpace(field.Value)
		if value == "" {
			continue
		}
		risky, err := checkRemoteText(value)
		if err != nil {
			return "", err
		}
		if risky {
			return field.Name, ErrTextRisk
		}
	}
	return fields[0].Name, ErrTextRisk
}

// CheckTextField 检测单个用户文本字段，本地规则与平台检测共同生效。
func CheckTextField(text string) error {
	if locallyRisky(text) {
		return ErrTextRisk
	}
	text = strings.TrimSpace(text)
	if text == "" {
		return nil
	}
	risky, err := checkRemoteText(text)
	if err != nil {
		return err
	}
	if risky {
		return ErrTextRisk
	}
	return nil
}

func checkRemoteText(text string) (bool, error) {
	client := getModerationClient()
	if !client.Enabled() {
		if config.C.IsProd() {
			return false, ErrModerationUnavailable
		}
		return false, nil
	}
	risky, err := client.CheckText(context.Background(), text)
	if err != nil {
		log.Printf("[content-security] text check failed: %v", err)
		return false, ErrModerationUnavailable
	}
	return risky, nil
}

// CheckImageURL 检测已上传到公网对象存储的图片。
func CheckImageURL(imageURL string) error {
	if strings.TrimSpace(imageURL) == "" {
		return ErrImageRisk
	}
	client := getModerationClient()
	if !client.Enabled() {
		if config.C.IsProd() {
			return ErrModerationUnavailable
		}
		return nil
	}
	risky, err := client.CheckImage(context.Background(), imageURL)
	if err != nil {
		log.Printf("[content-security] image check failed: %v", err)
		return ErrModerationUnavailable
	}
	if risky {
		return ErrImageRisk
	}
	return nil
}

func getModerationClient() *contentsecurity.Client {
	cfg := config.C.Douyin
	moderationMu.Lock()
	defer moderationMu.Unlock()
	if moderationClient == nil || moderationClientID != cfg.AppID || moderationSecret != cfg.AppSecret {
		moderationClient = contentsecurity.New(cfg.AppID, cfg.AppSecret)
		moderationClientID = cfg.AppID
		moderationSecret = cfg.AppSecret
	}
	return moderationClient
}

func locallyRisky(text string) bool {
	if utf8.RuneCountInString(text) > 300 {
		return true
	}
	lower := strings.ToLower(strings.TrimSpace(text))
	if urlPattern.MatchString(lower) || phonePattern.MatchString(lower) {
		return true
	}

	compacted := compactText(lower)
	for _, rawWord := range riskWords() {
		word := compactText(strings.ToLower(strings.TrimSpace(rawWord)))
		if word != "" && strings.Contains(compacted, word) {
			return true
		}
	}
	return false
}

func compactText(value string) string {
	value = norm.NFKC.String(strings.ToLower(value))
	var builder strings.Builder
	for _, char := range value {
		if char == '\u200b' || char == '\u200c' || char == '\u200d' || char == '\u2060' || char == '\ufeff' ||
			(char >= '\u202a' && char <= '\u202e') || (char >= '\u2066' && char <= '\u2069') {
			continue
		}
		if unicode.IsSpace(char) || unicode.IsPunct(char) || unicode.IsSymbol(char) {
			continue
		}
		builder.WriteRune(char)
	}
	return builder.String()
}

func riskWords() []string {
	words := append([]string{}, defaultRiskWords...)
	for _, item := range regexp.MustCompile(`[,\n;，；]+`).Split(os.Getenv("CONTENT_RISK_WORDS"), -1) {
		if word := strings.TrimSpace(item); word != "" {
			words = append(words, word)
		}
	}
	return words
}
