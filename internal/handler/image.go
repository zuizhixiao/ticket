package handler

import (
	"bytes"
	"encoding/base64"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"ticket/internal/config"
	"ticket/internal/middleware"
	"ticket/internal/model"
	"ticket/internal/pkg/response"
	"ticket/internal/service"
)

// Upload 上传图片(multipart: file + type)。
// 支持游客上传 poster/product(记录 userId=0);
// 带有效登录态时记录归属;avatar/template 仅登录且管理员可用。
func Upload(c *gin.Context) {
	claims, _ := middleware.ClaimsOf(c) // 可选鉴权:可能为 nil(游客)

	imgType := c.PostForm("type")
	if imgType == "" {
		imgType = model.ImageTypeProduct
	}
	userId, isAdmin, ok := uploader(c, claims, imgType)
	if !ok {
		return
	}

	file, header, err := c.Request.FormFile("file")
	if err != nil {
		response.ParamError(c, "请选择要上传的图片")
		return
	}
	defer file.Close()

	img, err := service.UploadImage(config.DB, service.UploadParam{
		UserId:      userId,
		ImgType:     imgType,
		IsAdmin:     isAdmin,
		Ip:          c.ClientIP(),
		Filename:    header.Filename,
		ContentType: header.Header.Get("Content-Type"),
		Size:        header.Size,
		Reader:      file,
	})
	if err != nil {
		replyServiceError(c, err)
		return
	}
	replyUploadedImage(c, img)
}

type base64UploadRequest struct {
	Type     string `json:"type"`
	Filename string `json:"filename"`
	Data     string `json:"data"`
}

// UploadBase64 为小程序部分运行时不兼容 multipart 时提供 JSON 上传通道。
func UploadBase64(c *gin.Context) {
	claims, _ := middleware.ClaimsOf(c)
	limit := int64(base64.StdEncoding.EncodedLen(service.MaxUploadBytes) + 64<<10)
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, limit)

	var req base64UploadRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ParamError(c, "图片数据无效或超出限制")
		return
	}
	if req.Type == "" {
		req.Type = model.ImageTypeProduct
	}
	userId, isAdmin, ok := uploader(c, claims, req.Type)
	if !ok {
		return
	}
	data := strings.TrimSpace(req.Data)
	if strings.HasPrefix(data, "data:image/") {
		if comma := strings.IndexByte(data, ','); comma >= 0 {
			data = data[comma+1:]
		}
	}
	raw, err := base64.StdEncoding.DecodeString(data)
	if err != nil || len(raw) == 0 {
		response.ParamError(c, "图片数据无效")
		return
	}

	img, err := service.UploadImage(config.DB, service.UploadParam{
		UserId:      userId,
		ImgType:     req.Type,
		IsAdmin:     isAdmin,
		Ip:          c.ClientIP(),
		Filename:    req.Filename,
		ContentType: "application/octet-stream",
		Size:        int64(len(raw)),
		Reader:      bytes.NewReader(raw),
	})
	if err != nil {
		replyServiceError(c, err)
		return
	}
	replyUploadedImage(c, img)
}

func uploader(c *gin.Context, claims *middleware.JWT, imgType string) (int, bool, bool) {
	if claims == nil {
		if imgType != model.ImageTypePoster && imgType != model.ImageTypeProduct {
			response.Forbidden(c, "请先登录后上传")
			return 0, false, false
		}
		return 0, false, true
	}
	return claims.UserId, claims.Role == model.RoleAdmin, true
}

func replyUploadedImage(c *gin.Context, img *model.Image) {
	response.OK(c, gin.H{
		"id":         img.Id,
		"url":        img.Url,
		"thumbUrl":   img.ThumbUrl,
		"filename":   img.Filename,
		"type":       img.Type,
		"createTime": img.CreateTime,
	})
}

// ListProducts 我的成品分页。
func ListProducts(c *gin.Context) {
	claims, _ := middleware.ClaimsOf(c)
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	size, _ := strconv.Atoi(c.DefaultQuery("size", "12"))
	list, total, err := service.UserProducts(config.DB, claims.UserId, page, size)
	if err != nil {
		response.ServerError(c, "查询失败")
		return
	}
	response.OK(c, gin.H{"list": list, "total": total, "page": page, "size": size})
}

// DeleteProduct 删除本人成品。
func DeleteProduct(c *gin.Context) {
	claims, _ := middleware.ClaimsOf(c)
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		response.ParamError(c, "参数错误")
		return
	}
	if err := service.DeleteUserProduct(config.DB, claims.UserId, id); err != nil {
		replyServiceError(c, err)
		return
	}
	response.OKMessage(c, "已删除", nil)
}
