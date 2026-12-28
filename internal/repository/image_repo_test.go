package repository

import (
	"testing"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"

	"ticket/internal/model"
)

func TestOnlyApprovedImagesAreListed(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.Image{}); err != nil {
		t.Fatal(err)
	}
	images := []model.Image{
		{UserId: 1, Type: model.ImageTypeProduct, Url: "https://example.com/approved.png", ModerationStatus: model.ModerationApproved},
		{UserId: 1, Type: model.ImageTypeProduct, Url: "https://example.com/pending.png", ModerationStatus: model.ModerationPending},
	}
	if err := db.Create(&images).Error; err != nil {
		t.Fatal(err)
	}

	list, err := PageImageByUserAndType(db, 1, model.ImageTypeProduct, 1, 20)
	if err != nil {
		t.Fatal(err)
	}
	total, err := CountImageByUserAndType(db, 1, model.ImageTypeProduct)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 1 || total != 1 || list[0].ModerationStatus != model.ModerationApproved {
		t.Fatalf("listed=%d total=%d items=%+v", len(list), total, list)
	}
}
