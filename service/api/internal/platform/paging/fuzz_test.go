package paging_test

import (
	"encoding/base64"
	"testing"

	"github.com/pradita/ac-project/service/api/internal/platform/paging"
)

// FuzzCursor: a cursor comes back from the client unsigned, so whatever it holds, the window it gives is one a list
// can be read at (IR964).
func FuzzCursor(f *testing.F) {
	window, err := paging.Resolve(
		pageAfter(nil),
		nil,
		1,
		1,
	)
	if err != nil {
		f.Fatal(err)
	}

	next := window.Next(1000)
	if next == nil {
		f.Fatal("no next page")
	}

	body, err := base64.RawURLEncoding.DecodeString(*next)
	if err != nil {
		f.Fatal(err)
	}

	f.Add(body)
	f.Add([]byte(`{"o":-1}`))
	f.Add([]byte(`null`))

	f.Fuzz(func(t *testing.T, body []byte) {
		for _, token := range []string{string(body), base64.RawURLEncoding.EncodeToString(body)} {
			query := pageAfter(&token)

			window, err := paging.Resolve(query, nil, 1, 1)
			if err == nil && (window.Offset < 0 || window.Offset+window.Limit <= 0) {
				t.Errorf("%q gives the offset %d", token, window.Offset)
			}
		}
	})
}

func pageAfter(cursor *string) paging.Query {
	return paging.Query{Cursor: cursor, Limit: nil, Sort: nil, Filters: nil}
}
