// shelf-view.js — static markup for the shelf view (single source of truth)
window.Views = {
  shelfHTML() {
    return "  <section class=\"hero\">\n    <h1><em>مَخزَن</em> — منابع فناوری اطلاعات و امنیت ملی</h1>\n    <p>کتاب‌ها و اسناد رسمی فارسی و انگلیسی، با توضیح فارسی هر منبع، PDF کامل یا لینک صفحهٔ رسمی ناشر، و واژه‌نامه‌ای که با یک لمس معنی هر اصطلاح را می‌دهد.</p>\n    <div class=\"stats\" id=\"stats\"></div>\n  </section>\n\n  <section class=\"shelfwrap\">\n    <div class=\"shelfhead\">\n      <div class=\"tabs\" id=\"topics\"></div>\n      <div class=\"controls\">\n        <input id=\"q\" class=\"search\" type=\"search\" placeholder=\"جست‌وجو در عنوان، موضوع، نویسنده…\" autocomplete=\"off\">\n        <div class=\"chips\" id=\"langChips\">\n          <button class=\"chip on\" data-lang=\"all\">همه زبان‌ها</button>\n          <button class=\"chip\" data-lang=\"fa\">فارسی</button>\n          <button class=\"chip\" data-lang=\"en\">انگلیسی</button>\n        </div>\n      </div>\n    </div>\n    <div id=\"shelf\" class=\"shelf\"></div>\n    <div id=\"empty\" class=\"empty\" hidden>چیزی پیدا نشد. فیلترها را بردار یا واژهٔ دیگری بنویس.</div>\n  </section>";
  }
};
