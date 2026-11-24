// SPDX-FileCopyrightText: 2026 The Pion community <https://pion.ly>
// SPDX-License-Identifier: MIT

// Package main runs a loopback-only TURN relay for the single-computer demo.
package main

import (
	"context"
	"log"
	"net"
	"os"
	"os/signal"
	"syscall"

	"github.com/pion/turn/v5"
)

const (
	endpoint = "127.0.0.1:13479"
	realm    = "campusdrop-local"
	username = "campusdemo"
	password = "campusdrop-loopback"
)

func main() {
	listener, err := net.Listen("tcp4", endpoint)
	if err != nil {
		log.Fatal(err)
	}

	key := turn.GenerateAuthKey(username, realm, password)
	server, err := turn.NewServer(turn.ServerConfig{
		Realm: realm,
		AuthHandler: func(request *turn.RequestAttributes) (string, []byte, bool) {
			if request.Username != username {
				return "", nil, false
			}
			return username, key, true
		},
		ListenerConfigs: []turn.ListenerConfig{{
			Listener: listener,
			RelayAddressGenerator: &turn.RelayAddressGeneratorStatic{
				RelayAddress: net.IPv4(127, 0, 0, 1),
				Address:      "127.0.0.1",
			},
			PermissionHandler: func(_ net.Addr, peerIP net.IP) bool {
				return peerIP.IsLoopback()
			},
		}},
	})
	if err != nil {
		log.Fatal(err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	log.Printf("CampusDrop TURN demo listening on %s", endpoint)
	<-ctx.Done()
	if err := server.Close(); err != nil {
		log.Print(err)
	}
}
