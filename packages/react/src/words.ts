const WORDS = {
  en: {
    tap: "Tap a text",
    keys: "Arrows choose, Enter edits, Esc ends",
    done: "Done",
    none: "There is no text of the project here",
    blocked: "Allow this site to open windows",
    choose: "Choose a text to edit",
  },
  vi: {
    tap: "Chạm vào một văn bản",
    keys: "Phím mũi tên để chọn, Enter để sửa, Esc để thoát",
    done: "Xong",
    none: "Ở đây không có văn bản nào của dự án",
    blocked: "Hãy cho phép trang này mở cửa sổ",
    choose: "Chọn một văn bản để sửa",
  },
};

export const words = () => (/^vi\b/i.test(navigator.language) ? WORDS.vi : WORDS.en);
