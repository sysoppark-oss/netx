// 안내 영상의 차례. 시각(초)은 영상을 만든 대본의 장면 시작이다(scripts/guide/ 로 다시 만들면 함께 바뀐다).
export type Chapter = { at: number; title: string };

export const INTRO_CHAPTERS: Chapter[] = [
  { at: 0, title: "시작" },
  { at: 10.2, title: "왜 만들었나" },
  { at: 25.2, title: "상황을 말하면 도구가 나옵니다" },
  { at: 40.1, title: "누르면 실행, 결과는 신호등으로" },
  { at: 51.0, title: "주요 특징" },
  { at: 73.6, title: "안전하게 만들었습니다" },
  { at: 89.0, title: "누가 쓰면 좋을까" },
  { at: 102.5, title: "이런 곳에 씁니다" },
];

export const USAGE_CHAPTERS: Chapter[] = [
  { at: 0, title: "시작" },
  { at: 11.9, title: "1. 처음 켜면 — 등급 고르기" },
  { at: 29.0, title: "1. 처음 켜면 — AI 연결은 선택" },
  { at: 44.6, title: "2. 화면 둘러보기" },
  { at: 61.1, title: "3. 상황 레시피로 진단하기" },
  { at: 79.8, title: "3. 실행 — 주의 단계는 한 번 더 확인" },
  { at: 95.5, title: "3. 실행 중 — 진행 표시와 중지" },
  { at: 106.2, title: "3. 결과 읽기" },
  { at: 121.4, title: "4. 그림으로 보기 — 소나 레이더" },
  { at: 135.0, title: "4. 그림으로 보기 — 네트워크 구성도" },
  { at: 146.1, title: "5. 전문가 화면 — 직접 명령" },
  { at: 165.1, title: "6. 최근 진단" },
  { at: 177.6, title: "6. 보고서 만들기" },
  { at: 190.5, title: "7. 캡처 분석" },
  { at: 205.3, title: "8. 넷엑스 터미널" },
  { at: 223.8, title: "9. 거점 관제 — 관제 PC 정하기" },
  { at: 239.3, title: "9. 거점 관제 — 거점에서 짝 맺기" },
  { at: 260.6, title: "10. 정보와 업데이트" },
  { at: 273.5, title: "기억해 둘 것" },
];
