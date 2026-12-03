package integration_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/pradita/ac-project/service/api/internal/ops"
	"github.com/pradita/ac-project/service/api/internal/seed"
)

// TestServicesDoNotWaitForEachOthersConnections: an operation keeps its transaction's connection while it asks another
// service, which needs a connection to answer. When both services' pools were held by operations asking each other, all
// of them waited until their callers gave up (the load test with 300 users: a fifth of the reads took 30 s and failed,
// on an idle database; IR951).
//
//nolint:paralleltest // the integration tests share one server and the seeded test database
func TestServicesDoNotWaitForEachOthersConnections(t *testing.T) {
	cluster := newClusterWith(t, "&pool_max_conns=2")
	reads := []struct {
		who    *actor
		op     string
		body   string
		domain string
	}{
		{customerA(), opSummariesGet, `{"kind":"customer","filters":{}}`, ops.DomainEquipment},
		{customerA(), "jobs.list", `{}`, ops.DomainMaintenance},
		{contrA(), opSummariesGet, `{"kind":"partner","filters":{}}`, ops.DomainEquipment},
		{contrA(), "jobs.list", `{}`, ops.DomainMaintenance},
		{customerA(), opInvoicesList, `{}`, ops.DomainBilling},
		{techA(), "units.list", `{}`, ops.DomainEquipment},
		{contrA(), "members.list", `{}`, ops.DomainIdentity},
	}

	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()

	const (
		callers = 6
		rounds  = 5
	)

	var running sync.WaitGroup

	for _, read := range reads {
		for range callers {
			running.Go(func() {
				for range rounds {
					method, target, body := ops.ClientRequest(read.op, read.body)
					req := httptest.NewRequestWithContext(ctx, method, target, body)
					req.Header.Set("Authorization", "Bearer "+read.who.token)
					req.Header.Set("X-Tenant-Id", seed.ID("tenant-a").String())
					req.Header.Set("X-Membership-Id", seed.ID(read.who.membership).String())

					rec := httptest.NewRecorder()
					cluster.srv[read.domain].Echo.ServeHTTP(rec, req)

					if rec.Code != http.StatusOK {
						t.Errorf("%s answered %d, want 200: %s", read.op, rec.Code, rec.Body)

						return
					}
				}
			})
		}
	}

	running.Wait()
}
