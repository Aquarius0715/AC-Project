package maintenance_test

import (
	"bytes"
	"image"
	"image/jpeg"
	"image/png"
	"testing"

	"github.com/pradita/ac-project/service/api/internal/modules/maintenance"
)

// FuzzImageSizeOK: whatever an upload holds, its header is read without a failure, and one that is taken is the type it
// says, within the pixel limits (IR389, IR964).
func FuzzImageSizeOK(f *testing.F) {
	var small, photo bytes.Buffer

	picture := image.NewGray(image.Rect(0, 0, 2, 2))
	if png.Encode(&small, picture) != nil || jpeg.Encode(&photo, picture, nil) != nil {
		f.Fatal("the seeds do not encode")
	}

	f.Add(small.Bytes())
	f.Add(photo.Bytes())

	f.Fuzz(func(t *testing.T, content []byte) {
		for mime, format := range map[string]string{"image/png": "png", "image/jpeg": "jpeg"} {
			if !maintenance.ImageSizeOK(mime, content) {
				continue
			}

			cfg, got, err := image.DecodeConfig(bytes.NewReader(content))
			if err != nil || got != format || cfg.Width > 16384 || cfg.Height > 16384 ||
				cfg.Width*cfg.Height > 50_000_000 {
				t.Errorf("taken as %s: %s %dx%d %v", mime, got, cfg.Width, cfg.Height, err)
			}
		}
	})
}
