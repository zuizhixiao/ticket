package handler

import (
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"ticket/internal/pkg/response"
	"ticket/internal/service"
)

const maxContentCheckBody = 64 << 10

// CheckText 在文字进入票面或成品前进行内容安全检查。
func CheckText(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxContentCheckBody)
	var req struct {
		Fields map[string]string `json:"fields"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || len(req.Fields) == 0 {
		response.ParamError(c, "文字内容格式错误")
		return
	}

	fieldOrder := []string{
		"movieTitle",
		"cinemaName",
		"hallSeat",
		"startTime",
		"exclusiveName",
		"language",
		"format",
	}
	fields := make([]service.TextField, 0, len(fieldOrder))
	for _, field := range fieldOrder {
		fields = append(fields, service.TextField{
			Name:  field,
			Value: strings.TrimSpace(req.Fields[field]),
		})
	}
	riskyField, err := service.CheckTextFields(fields)
	if err != nil {
		if errors.Is(err, service.ErrTextRisk) {
			response.OK(c, gin.H{
				"safe":    false,
				"field":   riskyField,
				"message": service.ErrTextRisk.Error(),
			})
			return
		}
		replyServiceError(c, err)
		return
	}
	response.OK(c, gin.H{"safe": true, "field": "", "message": "ok"})
}
