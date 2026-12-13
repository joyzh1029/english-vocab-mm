# 영어 단어 공부 · Jr. Test Prep. M(M) I2-A

LEO 복습용 웹 앱: https://joyzh1029.github.io/english-vocab-mm/

- LF / NS (스펠링 외우기), FW (Miracle Island 2, 읽기만), 문법·표현 Day 1-18
- 학습(전체 듣기) → 테스트(10문제, 고르기) 또는 LF/NS 키보드 스펠링 → 오답노트(localStorage)
- 섞어서 테스트에서 「키보드로 쓰기」를 켜면 LF·NS 단어를 직접 입력해요. 끄면 지금까지처럼 고르기 테스트예요.
- 학습 기록: 테스트를 끝내면 이 기기에 저장되고, 가족 암호로 [leo-vocab-log](https://leo-vocab-log.joyzh1029.workers.dev) 에 맞춰요. 오답노트·진도 내보내기는 그대로 이 기기에만 있어요.

학습 기록 API는 `worker/` (Cloudflare Worker + D1 `leo-vocab-log`). 가족 암호는 Worker 비밀 `ACCESS_CODE` 이고 저장소에 없습니다. 로컬 확인: `cd worker && npm install && npm test`. 암호를 바꾸려면 `cd worker && npx wrangler secret put ACCESS_CODE` (값은 터미널에 직접 입력). 이미 연결한 기기는 그대로 두고, 새 기기는 새 암호가 필요해요.
- 사진 전사 원문: [transcription.md](transcription.md)
- 음성: edge-tts (en-US-JennyNeural / ko-KR-SunHiNeural), 32 kbps mp3
