FROM golang:1.27-alpine AS build

WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/poster-api ./cmd/api

FROM alpine:3.22
RUN apk add --no-cache ca-certificates && addgroup -S poster && adduser -S -G poster poster
COPY --from=build /out/poster-api /usr/local/bin/poster-api
USER poster
EXPOSE 8081
ENTRYPOINT ["/usr/local/bin/poster-api"]
