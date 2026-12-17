# 안내 영상 만들기

NetX의 [안내] 메뉴에서 여는 두 영상(`public/guide/intro.mp4`, `public/guide/usage.mp4`)을 만드는 대본과 도구.

- `intro.json`, `usage.json`: 장면별 대본. `text`는 읽는 글(영어 약자는 한글 소리로 적음), `head`는 화면 제목, `visual`은 `title`·`points`·`shot:<화면 이름>`, `boxes`는 화면에서 강조할 자리(1280×720 기준), `box_at`은 강조가 켜지는 문장 번호.
- `narrate.py`: 문장마다 목소리를 만들어 장면별 wav와 `timing.json`을 쓴다. 지금 목소리는 sherpa-onnx의 `vits-mimic3-ko_KO-kss_low`(AI 합성).
- `render.py`: 장면 그림(1920×1080, 자막 포함)을 그리고 소리와 합쳐 mp4로 잇는다.
- 화면 사진(`shots/*.png`)은 리눅스 가상 화면에서 NetX 개발판을 1280×720으로 띄워 찍었다(저장소에는 넣지 않음).
- 앱에 넣는 파일은 만든 영상을 `-crf 30 -g 300`, 소리 64k로 다시 줄인 것이다.
- 사람 목소리로 바꿀 때: 장면별 녹음(wav)을 `narrate.py`의 출력 자리에 두고 `timing.json`의 문장 시각을 맞춘 뒤 `render.py`만 다시 돌린다. 장면 시각이 바뀌면 `src/lib/guide.ts`의 차례 시각도 고친다.
