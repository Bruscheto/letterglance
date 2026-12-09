import type { Settings } from "./types.ts";

export function mailSoundPath(sound: Settings["mailSound"]): string {
  return `sounds/${sound === "yaru" || sound === "ocean" ? sound : "oxygen"}.ogg`;
}

let playing: HTMLAudioElement | undefined;
export function playMailSound(sound: Settings["mailSound"]): void {
  playing?.pause();
  playing = new Audio(new URL(mailSoundPath(sound), document.baseURI).href);
  void playing.play().catch(() => {});
}
