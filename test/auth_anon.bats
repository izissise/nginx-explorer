#!/usr/bin/env bats
bats_require_minimum_version 1.5.0

driver=docker
if command -v podman &>/dev/null; then
    driver=podman
fi

setup_file() {
    export TEST_DIR
    TEST_DIR=$( cd "${BATS_TEST_FILENAME%/*}" >/dev/null 2>&1 && pwd )
    ROOT_DIR=${TEST_DIR}/../

    mkdir -p "${TEST_DIR}"/test_runtime/{uploads_anon,download_anon}
    rm -f "${TEST_DIR}"/test_runtime/{basic_anon.htpasswd,accessuri_anon.map}
    touch "${TEST_DIR}"/test_runtime/{basic_anon.htpasswd,accessuri_anon.map}

    "${ROOT_DIR}"/ngxp.sh user_add \
        "${TEST_DIR}"/test_runtime/{basic_anon.htpasswd,accessuri_anon.map} lan_anon "" /
    "${ROOT_DIR}"/ngxp.sh user_add \
        "${TEST_DIR}"/test_runtime/{basic_anon.htpasswd,accessuri_anon.map} hack "toor" /noaccess
    "${ROOT_DIR}"/ngxp.sh user_add \
        "${TEST_DIR}"/test_runtime/{basic_anon.htpasswd,accessuri_anon.map} wan_anon "" /

    cat > "${TEST_DIR}/test_runtime/nginx_anon.conf" <<EOF
    worker_processes 1;
    error_log /var/log/nginx/error.log warn;
    pid /tmp/nginx.pid;
    events {
        worker_connections 1024;
    }
    http {
        proxy_temp_path /tmp/proxy_temp;
        client_body_temp_path /tmp/client_temp;
        fastcgi_temp_path /tmp/fastcgi_temp;
        uwsgi_temp_path /tmp/uwsgi_temp;
        scgi_temp_path /tmp/scgi_temp;

        include /etc/nginx/mime.types;
        default_type application/octet-stream;

        log_format main '\$remote_addr - \$remote_user [\$time_local] "\$request" '
                        '\$status \$body_bytes_sent "\$http_referer" '
                        '"\$http_user_agent" "\$http_x_forwarded_for"';
        access_log /var/log/nginx/access.log main;
        # error_log /dev/stderr debug;

        include /etc/nginx/conf.d/*.conf;
    }
EOF

    "$driver" run \
        --name="bats_nginx_explorer_test_server_anon" \
        -d \
        --user="$(id -u):$(id -g)" \
        --userns=keep-id --cap-drop=ALL \
        --tmpfs=/tmp:rw,noexec,nosuid,size=70m \
        --expose=8080 -p 8087:8080 \
        -v "${TEST_DIR}/test_runtime/download_anon:/home/user/downloads:ro" \
        -v "${TEST_DIR}/test_runtime/uploads_anon:/home/user/uploads:rw" \
        -v "${TEST_DIR}/test_runtime/nginx_anon.conf:/etc/nginx/nginx.conf:ro" \
        -v "${ROOT_DIR}:/var/www/ngxp:ro" \
        -v "${ROOT_DIR}/nginx-explorer.conf:/etc/nginx/conf.d/default.conf:ro" \
        -v "${TEST_DIR}/test_runtime/basic_anon.htpasswd:/opt/ngxp/basic.htpasswd:ro" \
        -v "${TEST_DIR}/test_runtime/accessuri_anon.map:/opt/ngxp/accessuri.map:ro" \
        nginx
}

teardown_file() {
    "$driver" stop "bats_nginx_explorer_test_server_anon"
    "$driver" logs "bats_nginx_explorer_test_server_anon" &> "${TEST_DIR}/test_runtime/nginx_anon.log"
    "$driver" rm "bats_nginx_explorer_test_server_anon"

    # remove test outputs (comment this out to see why a test failed)
    rm -rf \
        "${TEST_DIR}/test_runtime/nginx_anon.conf" \
        "${TEST_DIR}"/test_runtime/{basic_anon.htpasswd,accessuri_anon.map} \
        "${TEST_DIR}/test_runtime/nginx_anon.log" \
        "${TEST_DIR}"/test_runtime/{uploads_anon,download_anon}
}

setup() {
    load 'bats/bats-support/load'
    load 'bats/bats-assert/load'
}

@test "responds 200 on GET  /                with local_anon user for listing" {
    curl -f -s -w "%{http_code}\n" -o "${TEST_DIR}"/test_runtime/test_anon_listing1 -X GET http://127.0.0.1:8087/
    rm -f "${TEST_DIR}"/test_runtime/test_anon_listing1
}
@test "responds 401 on GET  /                with a logged in user that change their username in cookie" {
    local cookie;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n hack:toor | base64)" http://127.0.0.1:8087/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')

    cookie=$(echo "$cookie" | sed 's#hack#lan_anon#;s#|/noaccess#|/#')  # cookie transform
    run curl -s -o "${TEST_DIR}"/test_runtime/test_anon_listing2 -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8087/
    assert_line '401'
    rm -f "${TEST_DIR}"/test_runtime/test_anon_listing2
}
@test "listing loads scripts that are served" {
    run curl -f -s http://127.0.0.1:8087/
    assert_output --regexp " user='(lan|wan)_anon' accesses='/[^']*' "
    assert_output --partial "src='/___ngxp/main.js'></script><script src='/___ngxp/video.js'></script><script src='/___ngxp/tv.js'></script>"
    curl -f -s -o /dev/null http://127.0.0.1:8087/___ngxp/main.js
    curl -f -s -o /dev/null http://127.0.0.1:8087/___ngxp/video.js
    curl -f -s -o /dev/null http://127.0.0.1:8087/___ngxp/tv.js
    run curl -f -s -I http://127.0.0.1:8087/___ngxp/main.js
    assert_line --partial 'Cache-Control: no-cache' # else an update gives the new ones with an old one
    assert_line --partial 'X-Content-Type-Options: nosniff'
}
@test "only the video.js of the app can be a service worker for the whole site, not one among the files" {
    run curl -f -s -I http://127.0.0.1:8087/___ngxp/video.js
    assert_line --regexp '^Service-Worker-Allowed: /.?$'
    touch "${TEST_DIR}"/test_runtime/download_anon/video.js
    for path in video.js ___ngxp/main.js ''; do
        run curl -f -s -I "http://127.0.0.1:8087/$path"
        assert_line --partial '200 OK'
        refute_line --partial 'Service-Worker-Allowed'
    done
    rm -f "${TEST_DIR}"/test_runtime/download_anon/video.js
}
@test "download file (simple)" {
    head -c 1048576 < /dev/urandom > "${TEST_DIR}"/test_runtime/download_anon/download_anon1
    curl -s -o "${TEST_DIR}"/test_runtime/test_anon_download1 -w "%{http_code}\n" -X GET http://127.0.0.1:8087/download_anon1
    cmp "${TEST_DIR}"/test_runtime/download_anon/download_anon1 "${TEST_DIR}"/test_runtime/test_anon_download1
    rm -f "${TEST_DIR}"/test_runtime/download_anon/download_anon1 "${TEST_DIR}"/test_runtime/test_anon_download1
}
@test "responds 401 on a VLC link of an anonymous user, or of one that has less access than the local network" {
    local until=$(($(date +%s) + 60)) user key md5
    touch "${TEST_DIR}"/test_runtime/download_anon/vlc
    assert_equal "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8087/vlc)" 200
    for user in lan_anon LAN_ANON wan_anon hack; do # nginx finds LAN_ANON in accessuri.map too
        key=$(sed -n "s/^${user,,} ${user,,}|\(.\{24\}\).*/\1/p" "${TEST_DIR}"/test_runtime/accessuri_anon.map)
        assert_equal "${#key}" 24
        md5=$(printf '%s' "$until $key" | openssl md5 -binary | base64 | tr '+/' '-_' | tr -d '=')
        assert_equal "$user $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:8087/___ngxp/vlc/$user/$until/$md5/~/vlc")" "$user 401"
    done
    assert_equal "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8087/___ngxp/vlc/key)" 401
    rm -f "${TEST_DIR}"/test_runtime/download_anon/vlc
}
