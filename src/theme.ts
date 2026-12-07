// The world's look is the island (섬) theme. Rooms on the server keep their old ids
// (agora, harbor, stoa, gymnasion, theatron); only the names people see live here.
import type { AgoraRoom } from "../shared/protocol";

document.documentElement.dataset.theme = "island";
localStorage.removeItem("agora.theme"); // left over from when the agora theme could be chosen

/** Place names and one-line descriptions. */
export const PLACE_TEXT: Record<AgoraRoom, [string, string]> = {
  agora: ["섬 광장", "큰 나무 아래 데크와 모닥불"],
  harbor: ["해변 카페", "파도 소리 들리는 오두막 카페"],
  stoa: ["등대 도서관", "대화 없이 조용히 공부하는 등대"],
  gymnasion: ["해변 체육관", "러닝머신, 자전거, 요가 매트"],
  theatron: ["조개 극장", "큰 스크린 앞 계단식 자리"],
};

export const placeName = (r: AgoraRoom): string => PLACE_TEXT[r][0];
