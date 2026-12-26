# sitetouch

![sitetouch: 화면을 누르면 코드로 이어진다](docs/images/cover.png)

[English](README.md) | **한국어**

![고칠 곳을 고르고, 바꾸고, 저장하고, 확인한 뒤 적용합니다](docs/images/overview.ko.png)

만들고 있는 사이트에서 고칠 곳을 누르고 모양이나 문구를 바꾸면, 그 변경이 코드에 들어갑니다. 폰에서도 됩니다.

간단한 문구는 바로 고쳐집니다. 나머지는 Claude Code나 Codex 같은 코딩 에이전트가 처리할 수 있는 정확한 요청이 됩니다. 작업이 끝나면 sitetouch가 페이지를 열어 요청한 대로 바뀌었는지 확인합니다.

## 한눈에 보는 동작

<img src="docs/tour/tour.gif" alt="화면을 눌러 코드 고치기 — 내 사이트에서 누르고 바꾸면, 확인을 거쳐 내 코드에 들어간다" width="960">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/tour/map-dark.png">
  <img src="docs/tour/map-light.png" alt="화면을 눌러 코드 고치기 — 내 사이트에서 누르고 바꾸면, 확인을 거쳐 내 코드에 들어간다">
</picture>

## 써 보기

macOS나 리눅스(윈도우는 WSL), Python 3.9 이상, git, Node 18 이상, Google Chrome이 필요합니다.

```sh
git clone https://github.com/kims6305-bjk/sitetouch
cd sitetouch
npm install
python3 server.py demo
```

<http://127.0.0.1:8920/>을 열고 **화면 수정**을 누른 뒤 제목을 눌러 보세요.

Node와 Chrome은 전후 사진과 자동 확인에만 씁니다. 없어도 편집은 되지만, 바로 저장은 되지 않고 결과는 **자동 확인 못 함**으로 표시됩니다.

## 내 사이트 연결하기

```sh
python3 server.py add ~/projects/my-site
python3 server.py serve
```

`add`는 Next.js, Vite, Astro, `$PORT`를 쓰는 dev 스크립트, `index.html`이 있는 폴더를 알아봅니다. 사이트에 필요한 패키지는 먼저 설치해 두세요. 그 밖의 사이트는 켜는 방법과 고쳐도 되는 파일을 알려 주면 됩니다.

```sh
python3 server.py add ~/projects/my-site --run "make dev PORT={port}" --sources "templates/**/*.html,static/**/*.css"
```

## 언제 유용한가

| 이럴 때 | 이렇게 |
|---|---|
| "이거 조금만 크게"를 채팅으로 설명하기 어렵다 | 눌러서 크기를 정합니다. 에이전트는 정확한 요소와 원래 값, 새 값을 받습니다 |
| 폰으로 보다가 오타를 찾았다 | 문구를 고치고 저장합니다. 코드에 한 번만 나오는 글이면 에이전트도 필요 없습니다 |
| 카드 전체를 똑같이 바꾸고 싶다 | **같은 모양 N개 모두**를 고릅니다 |
| 어떻게 고쳐야 할지 모르겠다 | 그 자리에 메모를 남깁니다 |
| 에이전트가 다 했다고 한다 | 전후 사진과 확인된 값을 봅니다 |

사이트를 새로 만들어 주는 도구는 아닙니다. 코드를 가지고 있는 사이트를 고칩니다.

## 저장하면 일어나는 일

1. sitetouch는 프로젝트의 복사본에서 작업합니다. 내 폴더는 바뀌지 않습니다.
2. 문구만 바꿨고 그 글이 코드에서 딱 한 곳에만 있으면 복사본의 코드를 바로 고칩니다. 고친 뒤 화면에 새 문구가 보이지 않으면 되돌리고 에이전트에게 넘깁니다.
3. 나머지는 에이전트에게 붙여넣을 한 문장이 나옵니다. 자세한 요청이 적힌 파일을 가리키는 문장입니다.
4. 에이전트가 그 파일에 적힌 마무리 명령을 실행하면, sitetouch가 페이지를 열어 값을 비교합니다. 확인하지 못한 것을 통과로 적지 않습니다.
   눌러야 나오는 팝업·탭·접힌 곳도 고칠 수 있습니다. 편집을 끈 채 열고, 편집을 켜서 고치세요. sitetouch가 거기까지 누른 순서를 기억했다가 확인할 때 다시 밟습니다. 값이 맞아도 고친 곳이 화면에 보이지 않으면 통과로 적지 않습니다.
5. **원본에 적용**을 누르면 내 폴더에 들어갑니다. 먼저 백업하고, 그사이 같은 파일을 직접 고쳤으면 멈춥니다.

`add`에 `--deploy "npm run deploy"`를 주면 마지막 단계에서 배포 명령도 실행합니다.

붙여넣기가 번거로우면 `SCREEN_EDITOR_WEBHOOK`에 주소를 적어 두세요. 요청이 `POST {"text": "..."}`로 갑니다.

## 폰에서 쓰기

두 기기를 [Tailscale](https://tailscale.com)에 연결하고 그 주소로 켭니다.

```sh
SCREEN_EDITOR_HOST=$(tailscale ip -4) python3 server.py serve
```

내 Tailscale 계정으로 로그인한 기기에서만 열립니다.

## 설정

| 환경변수 | 기본값 | 뜻 |
|---|---|---|
| `SCREEN_EDITOR_HOST` | `127.0.0.1` | 여는 주소 |
| `SCREEN_EDITOR_PORT` | `8920` | 목록 화면 포트. 사이트는 그다음 번호를 씁니다 |
| `SCREEN_EDITOR_DATA` | `data/` | 작업본, 요청, 백업, 로그 |
| `SCREEN_EDITOR_SITES` | `sites.json` | 연결한 사이트. 예시는 `sites.example.json` |
| `SCREEN_EDITOR_LANG` | 시스템 언어 | 명령줄과 요청 파일의 언어. `en` 또는 `ko` |
| `SCREEN_EDITOR_WEBHOOK` | 없음 | 요청을 보낼 주소 |
| `SCREEN_EDITOR_WEBHOOK_TOKEN_FILE` | 없음 | 그 주소에 쓸 Bearer 토큰이 든 파일 |
| `SCREEN_EDITOR_CHROME` | 설치된 Chrome | Chrome이나 Chromium 경로 |
| `SCREEN_EDITOR_CHROME_ARGS` | 없음 | Chrome에 더할 인자. 컨테이너에서는 `--no-sandbox` 등 |

## 안전

- 기본으로 내 컴퓨터에서만 열리고, `0.0.0.0`으로는 시작하지 않습니다.
- 다른 웹사이트가 변경을 보낼 수 없습니다. 쓰기 요청은 호스트, 출처, 헤더가 모두 맞아야 합니다.
- 같은 컴퓨터에 로그인한 다른 사용자는 열 수 있습니다. 여럿이 쓰는 컴퓨터라면 주의하세요.
- 사이트의 개발 서버를 실행하고, 정해 두었다면 배포 명령도 실행합니다. 믿을 수 있는 프로젝트만 연결하세요.
- 페이지의 글은 내 메모와 구분해 자료로만 에이전트에게 전달합니다. 페이지가 에이전트를 속일 위험은 줄지만 없어지지는 않습니다. 적용하기 전에 바뀐 코드를 읽어 보세요.
- 확인할 때 단추를 다시 누릅니다. 보내기·저장·삭제·결제·로그인처럼 되돌리기 어려워 보이는 단추, 폼 제출, 다른 주소로 가는 링크는 기억하지도 누르지도 않습니다. 입력한 글은 기억하지 않습니다. 순서를 밟기 시작하면 페이지가 보내는 쓰기 요청, 새 창, 내려받기, 이동을 막습니다.
- 막지 못하는 것: GET 요청만으로 데이터를 바꾸는 주소와 웹 워커 안에서 여는 WebSocket. 페이지를 처음 열 때 사이트가 스스로 보내는 요청도 전처럼 나갑니다.
- 위 규칙 때문에 열지 못한 화면, 키보드나 마우스 올리기로만 열리는 화면은 **확인 필요**가 됩니다. 직접 보고 확인을 누르면 됩니다.
- `data/`에는 프로젝트 복사본과 화면 사진이 들어갑니다. git이 무시하도록 해 두었으니 그대로 두세요.

## 시험한 것

- 서버 시험 54개와 브라우저 시험 29개가 macOS(Chrome)에서 통과합니다. 눌러야 나오는 화면을 다루기 전의 판은 데비안 리눅스(Chromium)에서도 통과했습니다.
- 새로 만든 Next.js, Vite + React, Astro 프로젝트로 연결, 편집, 저장, 확인, 적용까지 macOS에서 해 봤습니다.
- 아직 안 해 본 것: 실제 안드로이드·아이폰(폰 시험은 Chrome의 폰 모드), WSL, Safari와 Firefox.

```sh
npm test
```

## 에이전트용

에이전트가 요청을 처리하는 방법은 [SKILL.md](SKILL.md)에 있습니다. 이 폴더를 에이전트의 스킬 폴더에 복사하거나 링크하면 됩니다.

## 라이선스

[MIT](LICENSE)
