// Package health is the container healthcheck subcommand that every service binary shares (container design §3).
package health

import (
	"context"
	"net"
	"net/http"
	"strconv"
	"time"
)

// timeout bounds the healthcheck's request (compose.yaml gives the healthcheck 3 s).
const timeout = 3 * time.Second

// maxPort is the highest TCP port.
const maxPort = 65535

// Check asks the process's own /healthz on 127.0.0.1 at the port of addr (":8080" as ADDR sets it, or a host and port
// such as "0.0.0.0:8080") and returns the exit code: 0 when the answer is 200 OK, 1 otherwise.
func Check(addr string) int {
	_, raw, err := net.SplitHostPort(addr)
	if err != nil {
		return 1
	}

	port, err := strconv.Atoi(
		raw,
	) // a number: the request can only go to this host's own port (IR945)
	if err != nil || port < 1 || port > maxPort {
		return 1
	}

	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	req, err := http.NewRequestWithContext(
		ctx,
		http.MethodGet,
		"http://127.0.0.1:"+strconv.Itoa(port)+"/healthz",
		http.NoBody,
	)
	if err != nil {
		return 1
	}

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return 1
	}

	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return 1
	}

	return 0
}
