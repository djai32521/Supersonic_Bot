# 🤖 슈퍼소닉 봇 (Supersonic Bot)

> **Google AI Studio · Gemini API**로 만든 무료 **목소리 조종 무한 러너**
> 마이크에 소리를 내면 로봇 BOT-7의 제트 엔진이 켜지고, 소리가 클수록 높이 납니다. 마이크가 없으면 스페이스바·클릭·터치를 누르고 있으면 돼요. Gemini가 테마별 코스(구역·색·난이도·로봇 무전)와 주행 리포트를 만들어 줍니다.

**🔗 바로 플레이:** https://djai32521.github.io/Supersonic_Bot/
**🧪 데모 모드(API 키 없이 모든 기능):** https://djai32521.github.io/Supersonic_Bot/?demo

![슈퍼소닉 봇 게임 화면](docs/game_ko.png)

## 주요 기능

| 기능 | 설명 |
|---|---|
| 🎤 목소리 조종 | Web Audio `AnalyserNode`로 마이크 음량(RMS)만 측정 → 추진력 0~100%. 시작 1초 동안 주변 소음을 재서 자동 보정 |
| ⌨️ 대체 조작 | 스페이스 · ↑ · W · 마우스 클릭 · 터치를 누르고 있는 동안 최대 추진 (목소리 모드에서도 함께 사용 가능) |
| 🏙️ 무한 러너 | 철탑 사이 틈을 통과, 위아래로 움직이는 경비 드론 피하기, 볼트 모으기, 속도 점점 증가 |
| 🗺️ 구역 시스템 | 네온 시티 → 사막 협곡 → 얼음 동굴 → 궤도 정거장 → 화산 코어. 구역마다 하늘색·네온색·틈 크기·드론 확률이 바뀜 |
| ✨ AI 코스 생성 | 테마 → Gemini가 **구조화 출력(JSON)**으로 구역 이름·하늘 그라데이션·난이도·로봇 무전 생성 → 앱이 값 범위를 검증 |
| 📻 로봇 무전 | 구역에 들어설 때 BOT-7의 무전(재치 + 조작 팁) |
| 🛰️ AI 주행 리포트 | 충돌 후 거리·충돌 원인·평균 추진 세기·도달 구역을 보내 등급(S~C)과 팁 3개 |
| 🔊 사운드 | 제트 엔진음·효과음 모두 WebAudio 합성 (음소거 버튼) |
| 🌐 한국어 / English | 기본 한국어, 상단 버튼으로 전환 (`?lang=en`) |
| 🔒 개인정보 | 서버 없음. 마이크 소리는 녹음·전송하지 않음. API 키는 브라우저 localStorage에만 저장 |

## 사용 방법

1. 키 없이도 **🚀 출발!**로 기본 코스를 바로 플레이할 수 있습니다.
2. 목소리로 하려면 **🎤 목소리 모드**를 고르고 마이크 권한을 허용하세요. 출발 직후 1초는 조용히(소음 측정).
3. AI 기능은 [Google AI Studio](https://aistudio.google.com/apikey)에서 **Get API key**로 무료 키를 받아 오른쪽 위 **API 키**에 저장합니다. 모델은 기본 `gemini-4-neon` / `gemini-4-carbon` / `gemini-helium` / 직접 입력.
4. 시작 화면에 코스 테마(예: "해저 도시")를 적고 **✨ AI 코스 생성** → 출발.
5. 충돌하면 **리포트 받기**로 관제탑 AI의 분석을 확인하세요.

## 핵심 코드 — 마이크 음량을 추진력으로

```js
const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
const an = audioCtx.createAnalyser(); an.fftSize = 1024;
audioCtx.createMediaStreamSource(stream).connect(an);   // 스피커로 내보내지 않고 분석만
const buf = new Float32Array(an.fftSize);
function micLevel(dt) {
  an.getFloatTimeDomainData(buf);
  const rms = Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length);
  const raw = Math.min(1, Math.max(0, (rms - noiseFloor * 1.6) / 0.09)); // 소음 바닥값 위만 사용
  level += (raw - level) * Math.min(1, dt * 14);                        // 부드럽게
  return level;                                                          // 0~1 = 추진력
}
vy += (1500 - Math.max(keyHeld ? 1 : 0, micLevel(dt)) * 3050) * dt;     // 중력 vs 추진
```

## 로컬 실행

```bash
git clone https://github.com/djai32521/Supersonic_Bot.git
cd Supersonic_Bot
npx serve .        # 마이크는 https 또는 localhost에서만 동작
```

## 파일 구조

```
index.html   화면 구조 + SEO 메타태그 + JSON-LD
app.js       Canvas 러너(물리·장애물·그리기), 마이크 음량 측정, Gemini 호출(코스·리포트), 사운드
i18n.js      한국어/영어 문구 + 기본 코스 + 데모 AI 코스
styles.css   스타일 (반응형, 모바일)
```

## 시리즈: Google AI Studio 게임 31선

19번째 게임입니다. 전체 목록은 블로그와 [GitHub 프로필](https://github.com/djai32521)에서 확인하세요.

## 라이선스

MIT

---

### English

**Supersonic Bot** — a free voice-controlled endless runner built with Google AI Studio (Gemini API). Make a sound into the microphone and robot BOT-7's jet fires — the louder, the higher it flies (only the volume is measured; nothing is recorded). No mic? Hold Space, click or touch. Gemini designs themed courses (zones, sky colours, difficulty, robot radio lines) as structured JSON and writes a mission-control report after each crash. Playable without an API key (`?demo` shows every AI feature). Default model `gemini-4-neon`.
