#!/usr/bin/env bash
# Memasang perantara SATUSEHAT di VPS Ubuntu yang berada di Indonesia.
#
# SATUSEHAT menolak koneksi dari Supabase (Singapura). Perantara ini menerima
# permintaan MedConnect lewat HTTPS, memeriksa kuncinya, lalu meneruskannya ke
# SATUSEHAT: /sandbox ke sistem uji coba, /produksi ke sistem asli. Isinya tidak
# disimpan dan tidak dicatat, dan alamat lain tidak bisa dituju lewat sini.
#
# Pakai (sebagai root), sesudah DNS nama ini diarahkan ke alamat IP VPS:
#   bash pasang.sh satusehat.myprima.id
# Aman diulang: kunci yang sudah ada dipakai lagi.
set -euo pipefail

NAMA="${1:-}"
[[ "$NAMA" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || { echo "Pakai: bash pasang.sh satusehat.myprima.id"; exit 1; }
[[ $EUID -eq 0 ]] || { echo "Jalankan sebagai root (sudo)."; exit 1; }

BERKAS_KUNCI=/etc/caddy/kunci-perantara
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q caddy openssl curl

umask 077
[[ -s "$BERKAS_KUNCI" ]] || openssl rand -hex 32 > "$BERKAS_KUNCI"
KUNCI="$(cat "$BERKAS_KUNCI")"

[[ -f /etc/caddy/Caddyfile.asli || ! -f /etc/caddy/Caddyfile ]] || cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.asli
teruskan() {
	cat <<BLOK
			reverse_proxy $1 {
				header_up Host {upstream_hostport}
				header_up -X-Perantara-Kunci
				header_up -X-Forwarded-For
				header_up -X-Forwarded-Host
				header_up -X-Forwarded-Proto
			}
BLOK
}
cat > /etc/caddy/Caddyfile <<CADDY
{
	# Catatan kesalahan Caddy memuat alamat dan header permintaan, jadi bisa
	# berisi NIK dan kunci. Dimatikan; catatan sertifikat tetap ada.
	log default {
		exclude http.log.error http.handlers.reverse_proxy
	}
}
$NAMA {
	@sah header X-Perantara-Kunci $KUNCI
	handle @sah {
		handle_path /sandbox/* {
$(teruskan https://api-satusehat-stg.dto.kemkes.go.id)
		}
		handle_path /produksi/* {
$(teruskan https://api-satusehat.kemkes.go.id)
		}
		respond "Alamat tidak dikenal" 404
	}
	respond "Ditolak" 403
}
CADDY
chown root:caddy /etc/caddy/Caddyfile
chmod 640 /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || { echo "Konfigurasi Caddy tidak sah."; exit 1; }

# Hanya membuka port bila firewall Ubuntu memang sedang dipakai.
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
fi
systemctl enable -q caddy
systemctl restart caddy

echo "Menunggu sertifikat HTTPS untuk $NAMA ..."
KODE=000
for _ in $(seq 1 12); do
  # Kunci dikirim lewat stdin supaya tidak terlihat di daftar proses.
  KODE="$(printf 'header = "X-Perantara-Kunci: %s"\n' "$KUNCI" | curl -s -m 15 -K - -o /dev/null -w '%{http_code}' \
    -X POST "https://$NAMA/sandbox/oauth2/v1/accesstoken?grant_type=client_credentials" -d 'client_id=tes&client_secret=tes' || true)"
  [[ "$KODE" == 000 ]] || break
  sleep 5
done

case "$KODE" in
  401) echo "BERHASIL: perantara terpasang dan SATUSEHAT menjawab." ;;
  403) echo "GAGAL (403): SATUSEHAT menolak koneksi dari VPS ini." ; exit 1 ;;
  000) echo "GAGAL: https://$NAMA belum bisa dibuka. Periksa DNS-nya sudah mengarah ke IP VPS ini, dan port 80 serta 443 terbuka." ; exit 1 ;;
  *)   echo "GAGAL: jawaban tidak terduga ($KODE)." ; exit 1 ;;
esac
echo "Kuncinya ada di $BERKAS_KUNCI. Jangan dikirim lewat chat atau tangkapan layar."
