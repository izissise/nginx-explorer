#!/usr/bin/env bats
bats_require_minimum_version 1.5.0

driver=docker
if command -v podman &>/dev/null; then
    driver=podman
fi

# https://regex101.com
# map ${user_cookie_accesses}\\${uri} $uri_access rex
# SHOULD MATCH
# /\/
# /nested\/nested/
# /___ngxp/upload/\/___ngxp/upload/
# /mpath/1|/mpath/3|/mpath/four\/mpath/1/
# /mpath/1|/mpath/3|/mpath/four\/mpath/3/
# /mpath/1|/mpath/3|/mpath/four\/mpath/four/ddd
# /abc|/a\/abc/
# /\/download1
# SHOULD NOT MATCH
# /nested\/nes
# /mpath/1|/mpath/3|/mpath/four\/mapth/1/file
# /abc|/a\/ab/
# /abc|/a\|/secreta\/secreta
# /abc|/a\/ab/no

setup_file() {
    export TEST_DIR
    TEST_DIR=$( cd "${BATS_TEST_FILENAME%/*}" >/dev/null 2>&1 && pwd )
    ROOT_DIR=${TEST_DIR}/../

    mkdir -p "${TEST_DIR}"/test_runtime/{uploads,download}
    rm -f "${TEST_DIR}"/test_runtime/{basic.htpasswd,accessuri.map}
    touch "${TEST_DIR}"/test_runtime/{basic.htpasswd,accessuri.map}

    "${ROOT_DIR}"/ngxp.sh user_add \
        "${TEST_DIR}"/test_runtime/{basic.htpasswd,accessuri.map} root roottestpass /
    "${ROOT_DIR}"/ngxp.sh user_add \
        "${TEST_DIR}"/test_runtime/{basic.htpasswd,accessuri.map} nested nestedtestpass /nested
    "${ROOT_DIR}"/ngxp.sh user_add \
        "${TEST_DIR}"/test_runtime/{basic.htpasswd,accessuri.map} upload uploadtestpass /___ngxp/upload/
    "${ROOT_DIR}"/ngxp.sh user_add \
        "${TEST_DIR}"/test_runtime/{basic.htpasswd,accessuri.map} mpath mpathtestpass /mpath/1 /mpath/3 /mpath/four
    "${ROOT_DIR}"/ngxp.sh user_add \
        "${TEST_DIR}"/test_runtime/{basic.htpasswd,accessuri.map} abc abctestpass /abc /a
    "${ROOT_DIR}"/ngxp.sh user_add \
        "${TEST_DIR}"/test_runtime/{basic.htpasswd,accessuri.map} vlc vlctestpass /vlc/1 /vlc/3 /vlc/four /vlc/abc /vlc/a
    echo 'short short|0123456789abcdef|/;' >> "${TEST_DIR}"/test_runtime/accessuri.map # written by hand

    cat > "${TEST_DIR}/test_runtime/nginx.conf" <<EOF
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

        include /etc/nginx/conf.d/*.conf;
    }
EOF

    "$driver" run \
        --name="bats_nginx_explorer_test_server" \
        -d \
        --user="$(id -u):$(id -g)" \
        --userns=keep-id --cap-drop=ALL \
        --tmpfs=/tmp:rw,noexec,nosuid,size=70m \
        --expose=8080 -p 8085:8080 \
        -v "${TEST_DIR}/test_runtime/download:/home/user/downloads:ro" \
        -v "${TEST_DIR}/test_runtime/uploads:/home/user/uploads:rw" \
        -v "${TEST_DIR}/test_runtime/nginx.conf:/etc/nginx/nginx.conf:ro" \
        -v "${ROOT_DIR}:/var/www/ngxp:ro" \
        -v "${ROOT_DIR}/nginx-explorer.conf:/etc/nginx/conf.d/default.conf:ro" \
        -v "${TEST_DIR}/test_runtime/basic.htpasswd:/opt/ngxp/basic.htpasswd:ro" \
        -v "${TEST_DIR}/test_runtime/accessuri.map:/opt/ngxp/accessuri.map:ro" \
        nginx
}

teardown_file() {
    "$driver" stop "bats_nginx_explorer_test_server"
    "$driver" logs "bats_nginx_explorer_test_server" &> "${TEST_DIR}/test_runtime/nginx.log"
    "$driver" rm "bats_nginx_explorer_test_server"

    rm -rf \
        "${TEST_DIR}"/test_runtime/{basic.htpasswd,accessuri.map} \
        "${TEST_DIR}/test_runtime/nginx.conf" \
        "${TEST_DIR}/test_runtime/nginx.log" \
        "${TEST_DIR}"/test_runtime/{uploads,download}
}

setup() {
    load 'bats/bats-support/load'
    load 'bats/bats-assert/load'
}

@test "responds 401 on GET  /                without cookie" {
    run curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8085/
    assert_line '401'
}
@test "responds 401 on GET  /                with a valid wrongly formatted cookie" {
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie "ngxp=/:wddewnope:/:/" http://localhost:8085/
    assert_line '401'
}
@test "responds 401 on GET  /                with a valid user but wrong secret cookie lan_anon" {
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie "ngxp=lan_anon:c01ee28a3dff1ccadfaa856b45bebff021adae93f3b74758:/" http://localhost:8085/
    assert_line '401'
}
@test "responds 401 on GET  /                with a valid user but wrong secret cookie" {
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie "ngxp=root:c01ee28a3dff1ccadfaa856b45cebff021adae93f3b74758:/" http://localhost:8085/
    assert_line '401'
}
@test "responds 401 on GET  /                with regex pwn" {
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie "ngxp=root:?" http://localhost:8085/
    assert_line '401'
}
@test "responds 403 on GET  /___ngxp/login   with correct creds" {
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie-jar - -X GET -H "authorization: Basic $(echo -n root:roottestpass | base64)" http://127.0.0.1:8085/___ngxp/login
    assert_line '403'
    refute_output 'ngxp' # cookie should not be set
}
@test "responds 200 on POST /___ngxp/login   with correct creds" {
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie-jar - -X POST -H "authorization: Basic $(echo -n root:roottestpass | base64)" http://127.0.0.1:8085/___ngxp/login
    assert_line '200'
    assert_output --partial 'ngxp' # cookie should be set
}
@test "responds 401 on POST /___ngxp/login   with wrong creds" {
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie-jar - -X POST -H "authorization: Basic $(echo -n root: | base64)" http://127.0.0.1:8085/___ngxp/login
    assert_line '401'
    refute_output 'ngxp' # cookie should not be set
}
@test "responds 401 on POST /___ngxp/login   with not set lan_anon" {
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie-jar - -X POST -H "authorization: Basic $(echo -n lan_anon: | base64)" http://127.0.0.1:8085/___ngxp/login
    assert_line '401'
    refute_output 'ngxp' # cookie should not be set
}
@test "responds 401 on POST /___ngxp/login   with unknown user" {
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie-jar - -X POST -H "authorization: Basic $(echo -n whoisthis:no | base64)" http://127.0.0.1:8085/___ngxp/login
    assert_line '401'
    refute_output 'ngxp' # cookie should not be set
}
@test "responds 401 on GET  /___ngxp/upload/ with nested user" {
    local cookie;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n nested:nestedtestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/___ngxp/upload/
    assert_line '401'
}
@test "responds 200 on GET  /___ngxp/upload/ with upload user" {
    local cookie;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n upload:uploadtestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/___ngxp/upload/
    assert_line '200'
}
@test "responds 200 on GET  /                with root user for listing" {
    local cookie;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n root:roottestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')

    curl -f -s -o "${TEST_DIR}"/test_runtime/test_listing1 --cookie "${cookie}" -X GET http://127.0.0.1:8085/
    rm -f "${TEST_DIR}"/test_runtime/test_listing1
}
@test "download file (simple)" {
    local cookie;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n root:roottestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')

    head -c 1048576 < /dev/urandom > "${TEST_DIR}"/test_runtime/download/download1
    curl -f -s -o "${TEST_DIR}"/test_runtime/test_download1 -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/download1
    cmp "${TEST_DIR}"/test_runtime/download/download1 "${TEST_DIR}"/test_runtime/test_download1
    rm -f "${TEST_DIR}"/test_runtime/download/download1 "${TEST_DIR}"/test_runtime/test_download1
}
@test "download file (nested)" {
    local cookie;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n root:roottestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')

    mkdir -p "${TEST_DIR}"/test_runtime/download/nested
    head -c 1048576 < /dev/urandom > "${TEST_DIR}"/test_runtime/download/nested/download2
    curl -f -s -o "${TEST_DIR}"/test_runtime/test_download2 -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/nested/download2
    cmp "${TEST_DIR}"/test_runtime/download/nested/download2 "${TEST_DIR}"/test_runtime/test_download2
    rm -f "${TEST_DIR}"/test_runtime/download/nested/download2 "${TEST_DIR}"/test_runtime/test_download2
}
@test "download at root with nested user fails" {
    local cookie;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n nested:nestedtestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')

    head -c 1048576 < /dev/urandom > "${TEST_DIR}"/test_runtime/download/download3
    run curl -s -o "${TEST_DIR}"/test_runtime/test_download3 -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/download3
    assert_line '401'
    ( ! cmp "${TEST_DIR}"/test_runtime/download/download3 "${TEST_DIR}"/test_runtime/test_download3 )
    rm -f "${TEST_DIR}"/test_runtime/download/download3 "${TEST_DIR}"/test_runtime/test_download3
}
@test "download at root with nested user fails (transformed cookie)" {
    local cookie;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n nested:nestedtestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')

    cookie=${cookie/|\/nested/|\/} # cookie transform

    head -c 1048576 < /dev/urandom > "${TEST_DIR}"/test_runtime/download/download33
    run curl -s -o "${TEST_DIR}"/test_runtime/test_download33 -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/download33
    assert_line '401'
    ( ! cmp "${TEST_DIR}"/test_runtime/download/download33 "${TEST_DIR}"/test_runtime/test_download33 )
    rm -f "${TEST_DIR}"/test_runtime/download/download33 "${TEST_DIR}"/test_runtime/test_download33
}
@test "download at nested with nested user ok" {
    local cookie;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n nested:nestedtestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')

    head -c 1048576 < /dev/urandom > "${TEST_DIR}"/test_runtime/download/nested/download4
    curl -s -o "${TEST_DIR}"/test_runtime/test_download4 -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/nested/download4
    cmp "${TEST_DIR}"/test_runtime/download/nested/download4 "${TEST_DIR}"/test_runtime/test_download4
    rm -f "${TEST_DIR}"/test_runtime/download/nested/download4 "${TEST_DIR}"/test_runtime/test_download4
}
@test "upload with nested user fail" {
    local cookie;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n nested:nestedtestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')

    head -c 1048576 < /dev/urandom > "${TEST_DIR}"/test_runtime/test_upload1
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie "${cookie}" -H 'Content-Type: application/octet-stream' -H 'Content-Disposition: attachment; filename="a"' --data-binary @"${TEST_DIR}"/test_runtime/test_upload1 -X POST http://127.0.0.1:8085/___ngxp/upload/
    assert_line '401'
    find "${TEST_DIR}"/test_runtime/uploads/ -type f | while read -r f; do
        ( ! cmp "${TEST_DIR}"/test_runtime/test_upload1 "$f" )
    done
    rm -f "${TEST_DIR}"/test_runtime/test_upload1
}
@test "upload with upload user ok" {
    local cookie sum;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n upload:uploadtestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')

    head -c 1048576 < /dev/urandom > "${TEST_DIR}"/test_runtime/test_upload2
    curl -f -s -o /dev/null -w "%{http_code}\n" --cookie "${cookie}" -H 'Content-Type: application/octet-stream' -H 'Content-Disposition: attachment; filename="b"' --data-binary @"${TEST_DIR}"/test_runtime/test_upload2 -X POST http://127.0.0.1:8085/___ngxp/upload/
    sum=$(md5sum "${TEST_DIR}"/test_runtime/test_upload2 | awk '{ print $1 }')
    md5sum "${TEST_DIR}"/test_runtime/uploads/* | awk '{ print $1 }' | grep "$sum"
    rm -f "${TEST_DIR}"/test_runtime/test_upload2
}
@test "upload returns file number" {
    local cookie fileno;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n upload:uploadtestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')

    head -c 1048576 < /dev/urandom > "${TEST_DIR}"/test_runtime/test_upload3
    fileno=$(curl -f -s -o - --cookie "${cookie}" -H 'Content-Type: application/octet-stream' -H 'Content-Disposition: attachment; filename="b"' --data-binary @"${TEST_DIR}"/test_runtime/test_upload3 -X POST http://127.0.0.1:8085/___ngxp/upload/)
    cmp "${TEST_DIR}"/test_runtime/test_upload3 "${TEST_DIR}"/test_runtime/uploads/"$fileno"
    rm -f "${TEST_DIR}"/test_runtime/test_upload3
}
@test "download at multiple path tree" {
    local cookie;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n mpath:mpathtestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')

    mkdir -p "${TEST_DIR}"/test_runtime/download/mpath/{1,2,3}

    head -c 512 < /dev/urandom > "${TEST_DIR}"/test_runtime/download/mpath/1/file
    head -c 512 < /dev/urandom > "${TEST_DIR}"/test_runtime/download/mpath/2/file
    head -c 512 < /dev/urandom > "${TEST_DIR}"/test_runtime/download/mpath/3/file
    head -c 512 < /dev/urandom > "${TEST_DIR}"/test_runtime/download/mpath/four
    head -c 512 < /dev/urandom > "${TEST_DIR}"/test_runtime/download/mpath/five

    run curl -s -o "${TEST_DIR}"/test_runtime/test_mpath1 -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/mpath/1/file
    assert_line '200'
    run curl -s -o "${TEST_DIR}"/test_runtime/test_mpath2 -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/mpath/2/file
    assert_line '401'
    run curl -s -o "${TEST_DIR}"/test_runtime/test_mpath3 -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/mpath/3/file
    assert_line '200'
    run curl -s -o "${TEST_DIR}"/test_runtime/test_mpath4 -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/mpath/four
    assert_line '200'
    run curl -s -o "${TEST_DIR}"/test_runtime/test_mpath5 -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/mpath/five
    assert_line '401'

    cmp "${TEST_DIR}"/test_runtime/download/mpath/1/file "${TEST_DIR}"/test_runtime/test_mpath1
    ( ! cmp "${TEST_DIR}"/test_runtime/download/mpath/2/file "${TEST_DIR}"/test_runtime/test_mpath2 )
    cmp "${TEST_DIR}"/test_runtime/download/mpath/3/file "${TEST_DIR}"/test_runtime/test_mpath3
    cmp "${TEST_DIR}"/test_runtime/download/mpath/four "${TEST_DIR}"/test_runtime/test_mpath4
    ( ! cmp "${TEST_DIR}"/test_runtime/download/mpath/five "${TEST_DIR}"/test_runtime/test_mpath5 )

    rm -f \
        "${TEST_DIR}"/test_runtime/download/mpath/1/file "${TEST_DIR}"/test_runtime/test_mpath1 \
        "${TEST_DIR}"/test_runtime/download/mpath/2/file "${TEST_DIR}"/test_runtime/test_mpath2 \
        "${TEST_DIR}"/test_runtime/download/mpath/3/file "${TEST_DIR}"/test_runtime/test_mpath3 \
        "${TEST_DIR}"/test_runtime/download/mpath/four "${TEST_DIR}"/test_runtime/test_mpath4 \
        "${TEST_DIR}"/test_runtime/download/mpath/five "${TEST_DIR}"/test_runtime/test_mpath5
}
@test "check auth for path subset and expansion" {
    local cookie;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n abc:abctestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')

    mkdir -p "${TEST_DIR}"/test_runtime/download/{abc,ab,a}
    touch "${TEST_DIR}"/test_runtime/download/ab/no

    run curl -s -o /dev/null -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/abc/
    assert_line '200'
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/ab/
    assert_line '401'
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/ab/no
    assert_line '401'
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie "${cookie}" -X GET 'http://127.0.0.1:8085/ab\/no'
    assert_line '401'
    run curl -s -o /dev/null -w "%{http_code}\n" --cookie "${cookie}" -X GET http://127.0.0.1:8085/a/
    assert_line '200'

    rm -rf "${TEST_DIR}"/test_runtime/download/{abc,ab,a}
}
@test "cannot craft url to get access" {
    # in the access rex modifying the first part like so (spaces added for lisibility)
    # from: ^(|[^\x5c]*\|)([^\|]+)(\x5c|\|[^\x5c]*\x5c)\2((?<=\/)|$|\/).*$
    # to:   ^(|.*\|)      ([^\|]+)(\x5c|\|[^\x5c]*\x5c)\2((?<=\/)|$|\/).*$
    # give access to the secret because the attacker can control where the separator (\) will be

    local cookie;
    cookie=$(curl -sf -o /dev/null -X POST --cookie-jar - -H "authorization: Basic $(echo -n nested:nestedtestpass | base64)" http://127.0.0.1:8085/___ngxp/login | grep ngxp | sed 's/.*\sngxp\s*/ngxp=/')

    head -c 512 < /dev/urandom > "${TEST_DIR}"/test_runtime/download/secret1

    run curl -s -o /dev/null -w "%{http_code}\n" --cookie "${cookie}" -X GET 'http://127.0.0.1:8085/|/secret1\/secret1'
    assert_line '401'
}
# VLC links, what the page does in signed_path(): vlc_link user folder file [until]. KEY replaces the one of the user
vlc_link() {
    local until=${4:-$(($(date +%s) + 60))} md5
    md5=$(printf '%s' "$until$2 ${KEY-$(vlc_key "$1")}" | openssl md5 -binary | base64 | tr '+/' '-_' | tr -d '=')
    printf 'http://127.0.0.1:8085/___ngxp/vlc/%s/%s/%s%s/~%s' "$1" "$until" "$md5" "$(encode_path "$2")" "$(encode_path "$3")"
}
encode_path() { jq -rn --arg path "$1" '$path | @uri | gsub("%2F"; "/")'; }
vlc_key() { sed -n "s/^$1 $1|\([0-9a-f]\{24\}\).*/\1/p" "${TEST_DIR}"/test_runtime/accessuri.map; }
cookie_of() { sed -n "s/^$1 \(.*\);$/ngxp=\1/p" "${TEST_DIR}"/test_runtime/accessuri.map; } # as a login gives it, there is a limit of logins
status_of() { curl -s -o /dev/null -w '%{http_code}' --path-as-is "$@"; }

@test "page: says nothing from a cookie that is not checked" { # another site of the same host can write one, with a script in it
    local cookie
    for cookie in "x'></script><script>alert(1)</script>|a" "x' onload='alert(1)|a" "nested|bad" "$(cookie_of nested | sed 's/^ngxp=//;s/|/|0/')"; do
        run curl -s --cookie "ngxp=$cookie" http://127.0.0.1:8085/
        assert_output --regexp " user='(lan|wan)_anon' accesses='' .*<noscript>user='(lan|wan)_anon' accesses='' - 401</noscript>"
        refute_output --regexp "alert|nested"
    done
    run curl -s --cookie "$(cookie_of nested)" http://127.0.0.1:8085/ # a good one
    assert_output --regexp " user='nested' accesses='/nested[^']*' "
}
@test "VLC link: reads the files of its folder, without a cookie" {
    local folder='/nested/Séries #1? 100%25+;'
    mkdir -p "${TEST_DIR}/test_runtime/download${folder}/Subs"
    printf 'the film' > "${TEST_DIR}/test_runtime/download${folder}/a #1?.mkv"
    printf 'subtitles' > "${TEST_DIR}/test_runtime/download${folder}/Subs/é.srt"
    assert_equal "$(curl -s "$(vlc_link nested "$folder" '/a #1?.mkv')?srt=Subs/%C3%A9.srt")" 'the film'
    assert_equal "$(curl -s -r 4-7 "$(vlc_link nested "$folder" '/a #1?.mkv')")" 'film'
    assert_equal "$(curl -s "$(vlc_link nested "$folder" /Subs/é.srt)")" 'subtitles'
    rm -rf "${TEST_DIR}/test_runtime/download${folder}"
}
@test "VLC link: gives the same access as the cookie, for each user" {
    local file root nested upload vlc user expected cookie link got
    mkdir -p "${TEST_DIR}"/test_runtime/download/{vlc/{1/in,2,3,abc,ab,a},nested/vlc4}
    while read -r file root nested upload vlc; do
        printf '%s' "$file" > "${TEST_DIR}/test_runtime/download${file}"
        for user in root nested upload vlc; do
            expected="$user $file ${!user}" cookie=$(cookie_of "$user") link=$(vlc_link "$user" "${file%/*}" "/${file##*/}")
            assert_equal "$user $file $(status_of --cookie "$cookie" "http://127.0.0.1:8085$file")" "$expected"
            assert_equal "$user $file $(status_of "$link")" "$expected"
            assert_equal "$user $file $(status_of "$(vlc_link "$user" '' "$file")")" "$expected" # signed for all the site
            got=$(curl -s "$link")
            if [ "${!user}" = 200 ]; then assert_equal "$got" "$file"; else refute [ "$got" = "$file" ]; fi
        done
    done <<'EOF'
/vlc4             200 401 401 401
/nested/vlc4/file 200 200 401 401
/vlc/1/file       200 401 401 200
/vlc/1/in/file    200 401 401 200
/vlc/2/file       200 401 401 401
/vlc/3/file       200 401 401 200
/vlc/four         200 401 401 200
/vlc/five         200 401 401 401
/vlc/abc/file     200 401 401 200
/vlc/ab/no        200 401 401 401
/vlc/a/file       200 401 401 200
EOF
    rm -rf "${TEST_DIR}"/test_runtime/download/{vlc,vlc4,nested/vlc4}
}
@test "VLC link: refused when it is not exactly the signed one" {
    mkdir -p "${TEST_DIR}"/test_runtime/download/nested/vlc{1,2,10}
    touch "${TEST_DIR}"/test_runtime/download/nested/vlc{1,2,10}/a
    local good until bad; good=$(vlc_link nested /nested/vlc1 /a)
    assert_equal "$(status_of "$good")" 200
    for bad in "${good/vlc1/vlc2}" "${good/vlc1/vlc10}" "${good/\/vlc1/}" "${good/\/nested\/vlc1/}" "${good/vlc1/vlc1\/~\/..\/vlc2}"; do
        assert_equal "$bad $(status_of "$bad")" "$bad 401" # another folder
    done
    for bad in "${good/~\/a/~/../../vlc2/a}" "${good/~\/a/~/..%2f..%2fvlc2%2fa}" "${good/~\/a/~/%2e%2e/%2e%2e/vlc2/a}" "${good/~\/a/~/%252e%252e/vlc2/a}" "${good/~\/a/..\/vlc2\/a}"; do
        assert_equal "$bad $(status_of "$bad")" "$bad 404" # out of its folder
    done
    assert_equal "$(status_of "${good/\/vlc\/nested\/1/\/vlc\/nested\/2}")" 401 # made to last
    for until in 1700000000 0 99999999999999999999; do
        assert_equal "$until $(status_of "$(vlc_link nested /nested/vlc1 /a "$until")")" "$until 401" # too old, or not a date
    done
    for until in -1 %20 +1900000000 1900000000,1 0x7fffffff; do
        assert_equal "$until $(status_of "$(vlc_link nested /nested/vlc1 /a "$until")")" "$until 404"
    done
    rm -rf "${TEST_DIR}"/test_runtime/download/nested/vlc{1,2,10}
}
@test "VLC link: refused with the key of another, or none" {
    touch "${TEST_DIR}"/test_runtime/download/vlc5
    local user
    assert_equal "$(status_of "$(vlc_link root '' /vlc5)")" 200
    assert_equal "$(status_of "$(KEY=$(vlc_key nested) vlc_link root '' /vlc5)")" 401
    for user in root short nobody lan_anon wan_anon default include 'root|' '|' '.*' '^.*$' '?' '\' '$user_cookie'; do # short: its secret is too short to have a key
        assert_equal "$user $(status_of "$(KEY='' vlc_link "$(encode_path "$user")" '' /vlc5)")" "$user 401"
    done
    rm -f "${TEST_DIR}"/test_runtime/download/vlc5
}
@test "VLC link: cannot be crafted to get access" { # see the test of the same name for the cookie
    printf 'a secret' > "${TEST_DIR}"/test_runtime/download/secret_vlc
    local folder file
    while read -r folder file; do
        run curl -s -w '%{http_code}' --path-as-is "$(vlc_link nested "${folder#-}" "$file")"
        assert_output --regexp '(401|404)$'
        refute_output --partial 'a secret'
    done <<'EOF'
/| /secret_vlc\/secret_vlc
/|/secret_vlc\ /secret_vlc
- /|/secret_vlc\/secret_vlc
/nested\ /secret_vlc
/nested|/secret_vlc\ /secret_vlc
/nested/.. /secret_vlc
/nested /../secret_vlc
- /nested/../secret_vlc
EOF
    rm -f "${TEST_DIR}"/test_runtime/download/secret_vlc
}
@test "VLC link: the cookie of another user changes nothing" {
    mkdir -p "${TEST_DIR}"/test_runtime/download/nested/vlc6
    touch "${TEST_DIR}"/test_runtime/download/{vlc6,nested/vlc6/a}
    local good; good=$(vlc_link nested /nested/vlc6 /a)
    assert_equal "$(status_of --cookie "$(cookie_of upload)" "$good")" 200
    assert_equal "$(status_of --cookie "$(cookie_of root)" "$(vlc_link nested '' /vlc6)")" 401
    assert_equal "$(status_of --cookie "$(cookie_of root)" "${good/vlc6/vlc7}")" 401
    rm -rf "${TEST_DIR}"/test_runtime/download/{vlc6,nested/vlc6}
}
@test "VLC link: only reads files, even for who can do all" {
    local user link tail method before; before=$(find "${TEST_DIR}"/test_runtime/uploads -type f -exec grep -l 'not mine' {} + | wc -l)
    mkdir -p "${TEST_DIR}"/test_runtime/download/vlc_dir
    touch "${TEST_DIR}"/test_runtime/download/vlc_dir/a
    for user in root upload; do
        for link in "$(vlc_link $user '' /___ngxp/upload/x)" "$(vlc_link $user /___ngxp /upload/x)" "$(vlc_link $user /___ngxp/upload /x)" "$(vlc_link $user '' /___ngxp/vlc/key)" "$(vlc_link $user /___ngxp/vlc /key)" "$(vlc_link $user '' /___ngxp/main.js)"; do
            assert_equal "$link $(status_of --data 'not mine' "$link")" "$link 404"
            assert_equal "$link $(status_of "$link")" "$link 404"
        done
    done
    link=$(vlc_link root '' /vlc_dir/a)
    assert_equal "$(status_of "$link")" 200
    for tail in //~/___ngxp/upload/x /~//___ngxp/upload/x /~/./___ngx%70/upload/x /%7e/%5f__ngxp%2fupload/x /x/../~/___ngxp/vlc/key /~/vlc_dir/../___ngxp/vlc/key; do # the same ones, in disguise
        assert_equal "$tail $(status_of --data 'not mine' "${link%/~/*}$tail")" "$tail 404"
    done
    for method in POST PUT DELETE; do
        assert_equal "$method $(status_of -X $method --data 'not mine' "$(vlc_link root /vlc_dir /a)")" "$method 405"
    done
    assert_equal "$(find "${TEST_DIR}"/test_runtime/uploads -type f -exec grep -l 'not mine' {} + | wc -l)" "$before"
    assert_equal "$(status_of "$(vlc_link root '' /vlc_dir/)")" 404 # no listing
    assert_equal "$(status_of "$(vlc_link root /vlc_dir /)")" 404
    assert_equal "$(status_of "$(vlc_link root '' /vlc_dir)")" 301 # nginx sends to its listing,
    assert_equal "$(status_of http://127.0.0.1:8085/vlc_dir/)" 401 # that needs the cookie
    rm -rf "${TEST_DIR}"/test_runtime/download/vlc_dir
}
@test "VLC link: a long address does not keep nginx busy" { # its regex tried each /~, for .3 s and then a 500
    local link many; link=http://127.0.0.1:8085/___ngxp/vlc/nested/1900000000/AAAAAAAAAAAAAAAAAAAAAA many=$(printf '/~%.0s' {1..3900})
    assert_equal "$(status_of "$link$many/")" 404
    assert_equal "$(status_of "$link$many/%0aa")" 401
}
@test "VLC link: a wrong one tells nothing about the user" {
    run curl -s http://127.0.0.1:8085/___ngxp/vlc/nested/1900000000/AAAAAAAAAAAAAAAAAAAAAA/a/~/b
    refute_output --partial '/nested'
    assert_equal "$output" "$(curl -s "$(vlc_link nested /nested /b 1700000000)")" # too old
}
@test "VLC link: its key is only for the logged user" {
    local cookie user secret; cookie=$(cookie_of nested)
    for user in root nested upload vlc; do
        assert_equal "$user $(curl -s --cookie "$(cookie_of $user)" http://127.0.0.1:8085/___ngxp/vlc/key)" "$user $(vlc_key $user)"
    done
    for cookie in '' 'ngxp=' 'ngxp=root' "ngxp=nested|$(vlc_key nested)|/nested" "${cookie/|\/nested/|\/}" "${cookie/nested|/root|}" "$(cookie_of short)" 'ngxp=root:?'; do
        assert_equal "$cookie $(status_of --cookie "$cookie" http://127.0.0.1:8085/___ngxp/vlc/key)" "$cookie 401" # the key is not enough to log in
    done
    secret=$(vlc_key nested)
    run curl -s "$(vlc_link nested /nested/vlc3 /missing)"
    assert_output --partial "status='404'"
    refute_output --partial "$secret"
}
