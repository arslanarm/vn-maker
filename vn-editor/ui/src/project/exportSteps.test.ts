import { afterEach, describe, expect, it } from "vitest";
import { setCurrentLocale } from "../i18n";
import { exportStepText, formatFileSize } from "./exportSteps";

afterEach(() => setCurrentLocale("en"));

describe("export steps (D2)", () => {
  it("speaks every vn-export step in first person in ru", () => {
    setCurrentLocale("ru");
    expect(exportStepText("Reading the project")).toBe("Чтение проекта");
    expect(exportStepText("Checking the story")).toBe("Проверка истории");
    expect(exportStepText("Packing animations")).toBe("Упаковка анимаций");
    expect(exportStepText("Packing the game bundle")).toBe("Упаковка файлов");
    expect(exportStepText("Writing the Linux build")).toBe("Сборка версии для Linux");
    expect(exportStepText("Writing the Windows build")).toBe("Сборка версии для Windows");
    expect(exportStepText("Writing the web build")).toBe("Сборка версии для браузера");
    expect(exportStepText("Writing the macOS build")).toBe("Сборка версии для macOS");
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
