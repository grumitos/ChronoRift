import { afterEach, describe, expect, test } from "bun:test";
import {
  downloadPercent,
  formatBytes,
  formatClock,
  formatDuration,
  formatPercent,
  formatThousands,
} from "../src/format";
import { currentLanguage, setLanguage } from "../src/i18n";

const NBSP = "\u00a0";
const originalLanguage = currentLanguage();

afterEach(() => {
  setLanguage(originalLanguage);
});

describe("formatting in the interface language", () => {
  test("formatBytes rolls over units after rounding and uses locale separators", () => {
    setLanguage("es");
    expect(formatBytes(0)).toBe(`0${NBSP}B`);
    expect(formatBytes(1024 ** 2 - 1)).toBe(`1${NBSP}MiB`);
    expect(formatBytes(102_350)).toBe(`100${NBSP}KiB`);
    expect(formatBytes(1_572_864)).toBe(`1,5${NBSP}MiB`);
    expect(formatBytes(1024 ** 3 * 1.5)).toBe(`1,5${NBSP}GiB`);

    setLanguage("en");
    expect(formatBytes(1_572_864)).toBe(`1.5${NBSP}MiB`);
    expect(formatBytes(1024 ** 2 - 1)).toBe(`1${NBSP}MiB`);
  });

  test("downloadPercent truncates to one decimal and caps at 99.9 until done", () => {
    expect(downloadPercent(12.39, false)).toBe(12.3);
    expect(downloadPercent(99.99, false)).toBe(99.9);
    expect(downloadPercent(100, false)).toBe(99.9);
    expect(downloadPercent(null, false)).toBe(0);
    expect(downloadPercent(-3, false)).toBe(0);
    expect(downloadPercent(99.99, true)).toBe(100);
  });

  test("formatThousands rounds before choosing decimals and keeps locale separators", () => {
    setLanguage("es");
    expect(formatThousands(999)).toBe("999");
    expect(formatThousands(23_868)).toBe(`23,9${NBSP}k`);
    expect(formatThousands(99_960)).toBe(`100${NBSP}k`);
    expect(formatThousands(999.6)).toBe(`1,0${NBSP}k`);

    setLanguage("en");
    expect(formatThousands(23_868)).toBe(`23.9${NBSP}k`);
  });

  test("formatClock and formatDuration truncate seconds into minutes and seconds", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(59.9)).toBe("0:59");
    expect(formatClock(60)).toBe("1:00");
    expect(formatClock(2194.9)).toBe("36:34");
    expect(formatClock(-4)).toBe("0:00");

    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(2_194_553)).toBe("36:34");
    expect(formatDuration(59_999)).toBe("0:59");
  });

  test("formatPercent uses a no-break space in Spanish and none in English", () => {
    setLanguage("es");
    expect(formatPercent(20)).toBe(`20${NBSP}%`);

    setLanguage("en");
    expect(formatPercent(20)).toBe("20%");
  });
});
