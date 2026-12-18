import { afterEach, describe, expect, it } from "vitest";
import { setCurrentLocale } from "../i18n";
import { exportStepText, formatFileSize } from "./exportSteps";

afterEach(() => setCurrentLocale("en"));

describe("export steps (D2)", () => {
  it("speaks every vn-export step in first person in ru", () => {
    setCurrentLocale("ru");
    expect(exportStepText("Reading the project")).toBe("Читаю проект");
    expect(exportStepText("Checking the story")).toBe("Проверяю историю");
    expect(exportStepText("Packing animations")).toBe("Упаковываю анимации");
    expect(exportStepText("Packing the game bundle")).toBe("Упаковываю файлы");
    expect(exportStepText("Writing the Linux build")).toBe("Собираю версию для Linux");
    expect(exportStepText("Writing the Windows build")).toBe("Собираю версию для Windows");
    expect(exportStepText("Writing the web build")).toBe("Собираю версию для браузера");
    expect(exportStepText("Writing the macOS build")).toBe("Собираю версию для macOS");
    expect(exportStepText("Export finished")).toBe("Экспорт завершён");
  });

  it("keeps en readable and shows unknown lines as they came", () => {
    expect(exportStepText("Writing the web build")).toBe("Building the browser version");
    expect(exportStepText("Packing the game bundle")).toBe("Packing the files");
    expect(exportStepText("Building templates: linux")).toBe("Building templates: linux");
    expect(exportStepText("Writing the Amiga build")).toBe("Building the Amiga version");
  });
});

describe("formatFileSize", () => {
  it("formats the written file in the editor's locale", () => {
    expect(formatFileSize(3_200_000, "ru")).toBe("3,2 МБ");
    expect(formatFileSize(3_200_000, "en")).toBe("3.2 MB");
    expect(formatFileSize(1_970_000, "en")).toBe("2.0 MB");
    expect(formatFileSize(17_900, "en")).toBe("17.9 kB");
    expect(formatFileSize(17_900, "ru")).toBe("17,9 КБ");
    expect(formatFileSize(512, "ru")).toBe("512 Б");
    expect(formatFileSize(2_500_000_000, "en")).toBe("2.5 GB");
  });
});
