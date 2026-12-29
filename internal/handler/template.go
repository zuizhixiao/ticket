package handler

import (
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"ticket/internal/config"
	"ticket/internal/pkg/response"
	"ticket/internal/service"
)

const maxTemplateImageBytes = 12 << 20

// PublicTemplates 编辑器使用的系统模板列表。
func PublicTemplates(c *gin.Context) {
	list, err := service.PublicTemplates(config.DB)
	if err != nil {
		response.ServerError(c, "获取模板失败")
		return
	}
	response.OK(c, gin.H{"list": list, "total": len(list)})
}

// PublicTemplateImage 将上架模板图片经现有 API 域名转发给小程序。
func PublicTemplateImage(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		response.ParamError(c, "模板参数错误")
		return
	}
	imageURL, err := service.PublicTemplateImageURL(config.DB, id)
	if err != nil {
		replyServiceError(c, err)
		return
	}

	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Get(imageURL)
	if err != nil {
		response.ServerError(c, "模板图片加载失败")
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		response.ServerError(c, "模板图片加载失败")
		return
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxTemplateImageBytes+1))
	if err != nil || len(raw) == 0 || len(raw) > maxTemplateImageBytes {
		response.ServerError(c, "模板图片加载失败")
		return
	}
	contentType := http.DetectContentType(raw)
	if !strings.HasPrefix(contentType, "image/") {
		response.ServerError(c, "模板图片格式错误")
		return
	}

	c.Header("Cache-Control", "public, max-age=3600")
	c.Data(http.StatusOK, contentType, raw)
}
