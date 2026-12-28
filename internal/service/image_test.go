package service

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"testing"
)

func TestDetectImageFormatUsesFileContent(t *testing.T) {
	src := image.NewRGBA(image.Rect(0, 0, 2, 2))
	src.Set(0, 0, color.RGBA{R: 255, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, src); err != nil {
		t.Fatal(err)
	}
	ext, contentType := detectImageFormat(buf.Bytes())
	if ext != ".png" || contentType != "image/png" {
		t.Fatalf("detectImageFormat() = %q, %q", ext, contentType)
	}
}
