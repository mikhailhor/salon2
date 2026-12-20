#!/bin/bash
cd /root/salon2/backend
exec /root/.nvm/versions/node/v22.23.1/bin/node --env-file-if-exists=.env dist/server.js
