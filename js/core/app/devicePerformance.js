// What the browser is willing to tell us about the device. Safari clamps
// hardwareConcurrency to four on iOS and does not expose deviceMemory, so a
// four-core reading there is not evidence of a low-end phone. Treat the core
// count as a low-end signal only when memory information confirms the reading;
// otherwise require a clearly tiny core count.
export function isLowEndDevice(navigatorLike = globalThis.navigator) {
  const hardware = Number(navigatorLike?.hardwareConcurrency || 0);
  const memory = Number(navigatorLike?.deviceMemory || 0);
  const memoryKnown = Number.isFinite(memory) && memory > 0;
  const lowCpu = Number.isFinite(hardware) && hardware > 0 && hardware <= (memoryKnown ? 4 : 2);
  const lowMemory = memoryKnown && memory <= 2;
  return lowCpu || lowMemory;
}
