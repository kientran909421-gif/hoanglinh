import "server-only";
import path from "node:path";
import { Font } from "@react-pdf/renderer";

let done = false;
export function registerFonts() {
  if (done) return;
  const dir = path.join(process.cwd(), "src/assets/fonts");
  Font.register({
    family: "BeVietnamPro",
    fonts: [
      { src: path.join(dir, "BeVietnamPro-400.ttf"), fontWeight: 400 },
      { src: path.join(dir, "BeVietnamPro-700.ttf"), fontWeight: 700 },
    ],
  });
  Font.registerHyphenationCallback((w) => [w]); // không ngắt âm tiết tiếng Việt
  done = true;
}
