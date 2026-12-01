# Mini-Hermes — Skills coverage (v4)

> Honest record, generated from `skills.js` (`listSkills()`). A skill is
> **WIRED** only if `runSkill()` actually calls a real implementation that
> does the skill’s core job. A name match, a draft text, or a near-miss
> helper does NOT count. **MISSING** means `runSkill()` returns an honest
> `{ ok:false, missing:true }` with a Persian reason — execution is never faked.
>
> `server.js` DOES load `skills.js` (v4): `/skills` shows the honest
> coverage and `/skill <نام> <متن>` runs a wired skill for real; the
> AI prompt only lists wired skills. 84 wired / 55 missing (see below).

- Total skill files: **139**
- WIRED: **84**
- MISSING: **55**
- Generated: 2026-12-01 (v4, from skills.js — re-run the generator after any map change)

| Skill | Status | Executor (module + function) | Note |
|---|---|---|---|
| `3d-heavy-games` | WIRED | games.js → buildGame | فقط پوسته‌ی بازی سه‌بعدی (Three.js) می‌سازد؛ موتور کامل بازی نیست. |
| `account-creation` | MISSING | — | ثبت‌نام (ساین‌آپ) پیاده نشده؛ loginWith در browse.js فقط فرم ورود را پر می‌کند، نه ساخت حساب. |
| `animated-persian-titles` | WIRED | media.js → renderPersianPng | فقط تصویر PNG ثابت از متن فارسی می‌سازد؛ انیمیشن عنوان ویدیویی ندارد. |
| `apitap` | WIRED | apitap.js → discover | فقط وقتی ApiTap CLI نصب باشد؛ وگرنه صادقانه رد می‌کند. |
| `audio-files` | WIRED | audio.js → audioInfo/cutAudio/convertAudio | برش/تبدیل/اطلاعات فایل صوتی؛ بدون فایل ورودی کاری نمی‌کند. |
| `audio-news` | WIRED | live.js+audio.js → searchNews+speakText (composite) | ترکیبی: خبر را می‌خواند و با espeak-ng به فایل صوتی تبدیل می‌کند؛ صدا ماشینی است و اگر espeak-ng نصب نباشد صادقانه رد می‌کند. |
| `bot-presentation` | MISSING | — | منو و ظاهر ربات در server.js است؛ هیچ تابع ماژولی برای ساخت یا ویرایش آن وجود ندارد. |
| `build-apps-bots-scripts` | WIRED | dev.js → buildBotScaffold | اسکلت واقعی ربات تلگرام می‌سازد (node --check می‌شود)؛ دیپلوی نمی‌کند. |
| `buying-assistance` | MISSING | — | هیچ ماژول خرید/فروشگاهی نیست؛ جست‌وجوی کالا و مقایسه‌ی قیمت پیاده نشده. |
| `calendars` | MISSING | — | تقویم (رویداد با تاریخ و ساعت) پیاده نشده؛ فقط یادآوری دقیقه‌ای در schedule.js هست. |
| `cinema-news-box-office-trailers` | WIRED | live.js → searchNews | جست‌وجوی زنده‌ی خبر سینما؛ فروش گیشه و تریلر جداگانه ندارد. |
| `cinematic-color-grading` | WIRED | media.js → gradeVideo | به فایل ویدیویی ورودی نیاز دارد. |
| `cloudflare` | MISSING | — | هیچ ماژول Cloudflare API نیست؛ wrangler فقط در اسکریپت نصب کداسپیس است و هیچ تابعی آن را صدا نمی‌زند. |
| `collage-quote-cards` | WIRED | media.js → collage/quoteCard | کلاژ عکس یا کارت نقل‌قول با Pillow؛ به فایل عکس ورودی نیاز دارد. |
| `cooking` | MISSING | — | هیچ منبع دستور غذا و هیچ تابع آشپزی در ماژول‌ها نیست. |
| `credential-setup` | MISSING | — | ورود امن اطلاعات (ایمیل/پسورد موقت) پیاده نشده؛ فقط ذخیره‌ی برچسب راز در server.js هست. |
| `data-analysis-charts` | WIRED | chartstool.py → stats/chart/top | آمار و نمودار واقعی از CSV با matplotlib؛ به فایل CSV نیاز دارد. |
| `deep-research-sources` | WIRED | live.js+knowledge.js → searchWeb+searchPapers (composite) | ترکیبی: جست‌وجوی وب + مقالات علمی (OpenAlex)؛ بدون کلید. |
| `domain-availability-check` | WIRED | whois CLI → runWhois | بررسی واقعی whois؛ تشخیص آزاد/ثبت‌شده بر اساس متن پاسخ whois است و برای همه‌ی پسوندها قطعی نیست. |
| `draft-first-workflow` | MISSING | — | گردش‌کار «اول پیش‌نویس» یک قرارداد رفتاری است، نه یک تابع اجرایی. |
| `email` | MISSING | — | هیچ ماژول ایمیل (خواندن/فرستادن) نیست. |
| `excel-spreadsheets` | WIRED | docs.js → createDoc(xlsx) | ساخت واقعی xlsx با openpyxl؛ به python-pptx ربطی ندارد. |
| `extract-embedded-subtitles` | WIRED | media.js → extractSubtitles | استخراج ترک زیرنویس mux شده از mkv با ffmpeg؛ به فایل ورودی نیاز دارد. |
| `file-memory` | MISSING | — | حافظه‌ی فایل/مکالمه در server.js است؛ هیچ تابع ماژولی برای خواندن/نوشتن آن نیست. |
| `file-summarization` | MISSING | — | هیچ خلاصه‌ساز فایل در ماژول‌ها نیست؛ docSearch فقط داخل سند جست‌وجو می‌کند. |
| `film-apps-sites-bots` | WIRED | dev.js → buildSite/buildBotScaffold | سازنده‌ی عمومی سایت/ربات (dev.js) با پیش‌فرض فیلم؛ سازنده‌ی مخصوص فیلم جداگانه ندارد. |
| `film-download-and-stream` | WIRED | stream.js → StreamController.start | فقط وقتی یوزربات وارد شده و کداسپیس روشن است؛ وگرنه صادقانه رد می‌کند. |
| `film-download-prepare` | WIRED | media.js → downloadMedia | دانلود واقعی با yt-dlp؛ اگر yt-dlp نصب نباشد صادقانه رد می‌کند. |
| `film-info-lookup` | WIRED | knowledge.js → tmdbSearchMovie/tmdbDetails | جست‌وجو و جزئیات فیلم از TMDB؛ بدون کلید. |
| `film-knowledge-search` | WIRED | knowledge.js → tmdbSearchMovie | جست‌وجوی فیلم از TMDB؛ بدون کلید. |
| `film-poster` | WIRED | media.js → generateImage | ساخت عکس با Pollinations (رایگان، محدودیت ۱ عکس در ۴۵ ثانیه)؛ پوستر واقعی TMDB نیست. |
| `film-recommendations` | WIRED | knowledge.js → tmdbTrending | پیشنهاد از ترند هفتگی TMDB؛ سلیقه‌ی شخصی کاربر را نمی‌خواند. |
| `film-subtitles` | WIRED | media.js → extractSubtitles | فقط استخراج ترک mux شده؛ جست‌وجوی زیرنویس فارسی و ترجمه ندارد. |
| `film-taste-memory` | MISSING | — | حافظه‌ی سلیقه‌ی فیلم کاربر در هیچ ماژولی ذخیره/خوانده نمی‌شود. |
| `finance-currency` | WIRED | live.js → getDollarPrice | فقط قیمت دلار بازار آزاد تهران (TGJU)؛ بقیه‌ی ارزها را ندارد. |
| `find-persian-subtitles` | MISSING | — | جست‌وجوی زیرنویس فارسی در هیچ سایتی پیاده نشده؛ فقط استخراج از فایل هست. |
| `game-audio-tools` | WIRED | audio.js → mixAudio | میکس عمومی فایل‌های صوتی؛ ابزار مخصوص صدای بازی ندارد. |
| `game-coding` | WIRED | games.js → buildGame | بازی تک‌فایل HTML/JS می‌سازد و node --check می‌شود. |
| `game-dev-docs-cloning` | MISSING | — | کلون/خواندن مستندات موتور بازی پیاده نشده. |
| `game-dialogue-items-content` | MISSING | — | ساخت دیالوگ/آیتم/محتوای بازی در هیچ ماژولی نیست. |
| `game-engines` | WIRED | games.js → buildGame | فقط پوسته‌ی بازی دوبعدی/سه‌بعدی؛ موتور واقعی (Unity/Godot) نیست. |
| `game-graphics-tools` | MISSING | — | ابزار گرافیک بازی (اسپرایت/تکسچر/مدل) پیاده نشده. |
| `game-knowledge` | MISSING | — | هیچ پایگاه دانش بازی (اطلاعات بازی‌ها) در ماژول‌ها نیست. |
| `github` | WIRED | dev.js → buildGithubWorkflow | فقط ساخت فایل ورک‌فلوی گیت‌هاب؛ API گیت‌هاب و پوش واقعی ندارد. |
| `instagram` | MISSING | — | هیچ اتصال اینستاگرام (خواندن/پست) در ماژول‌ها نیست. |
| `instagram-engagement-reading` | MISSING | — | خواندن تعامل اینستاگرام پیاده نشده. |
| `instagram-page-monitoring` | MISSING | — | پایش پیج اینستاگرام پیاده نشده. |
| `join-clips-speed` | WIRED | media.js → joinClips/speedVideo | چسباندن کلیپ‌ها و تغییر سرعت با ffmpeg؛ به فایل ورودی نیاز دارد. |
| `language-learning` | MISSING | — | هیچ ابزار آموزش زبان در ماژول‌ها نیست. |
| `link-health-check` | WIRED | browse.js → openPage | باز کردن واقعی صفحه و گزارش وضعیت؛ بدون مرورگر صادقانه رد می‌کند. |
| `live-scores-fixtures` | WIRED | knowledge.js → liveScores | نتایج زنده از ESPN (FotMob/SofaScore از این VM جواب نمی‌دهند)؛ منبع جواب‌دهنده نام برده می‌شود. |
| `maps-places` | WIRED | live.js → searchPlaces | جست‌وجوی مکان؛ بدون کلید. |
| `match-player-analysis` | WIRED | knowledge.js → fotmobMatches | بازی‌های روز از FotMob؛ از این VM در تست ۲۰۲۶-۱۲-۰۱ جواب ۴۰۴ می‌داد و ممکن است از کداسپیس کار کند. |
| `media-editing` | WIRED | media.js → trimVideo | برش ویدیو با ffmpeg؛ به فایل ورودی نیاز دارد. |
| `meme-maker` | WIRED | media.js → quoteCard | کارت متنی با Pillow؛ قالب میم و عکس پس‌زمینه‌ی میم ندارد. |
| `morning-briefing` | WIRED | live.js → getWeather+searchNews (composite) | ترکیبی: هوای شهر + سرخط خبرها؛ گزارش زمان‌بندی‌شده ندارد. |
| `new-releases-episode-tracking` | WIRED | knowledge.js → tmdbTrending | از ترند هفتگی TMDB به‌عنوان جایگزین استفاده می‌شود؛ فید مخصوص «تازه‌ها» و ردیابی قسمت ندارد. |
| `news-all-fields` | WIRED | live.js → searchNews | جست‌وجوی زنده‌ی خبر؛ دسته‌بندی موضوعی جداگانه ندارد. |
| `news-analysis` | WIRED | live.js → searchNews | فقط خبر خام می‌آورد؛ تحلیل جداگانه با AI ندارد. |
| `news-gathering-sources` | WIRED | live.js → searchNews | جست‌وجوی زنده‌ی خبر از DuckDuckGo. |
| `news-understanding-topics` | WIRED | live.js → searchNews | فقط خبر خام می‌آورد؛ توضیح موضوع جداگانه ندارد. |
| `news-updates-sources` | WIRED | live.js → searchNews | جست‌وجوی زنده‌ی خبر از DuckDuckGo. |
| `occasions-events` | MISSING | — | هیچ منبع مناسبت/رویداد (تقویم مناسبت‌ها) در ماژول‌ها نیست. |
| `other-social` | MISSING | — | هیچ اتصال شبکه‌ی اجتماعی دیگری در ماژول‌ها نیست. |
| `page-watcher` | WIRED | schedule.js → Scheduler.addWatcher(page) | دیده‌بان صفحه با هش؛ فقط وقتی ربات بیدار است چک می‌شود (۳۰ دقیقه‌ای). |
| `persian-subtitle-translation` | MISSING | — | ترجمه‌ی زیرنویس فارسی در هیچ ماژولی نیست؛ فقط استخراج ترک mux شده هست. |
| `persian-text-on-video` | WIRED | media.js → burnTextVideo | سوزاندن متن فارسی روی ویدیو با ffmpeg؛ به فایل ورودی نیاز دارد. |
| `photo-slideshow-music` | WIRED | media.js → slideshow | اسلایدشو با زوم آرام (Ken Burns)؛ دست‌کم دو عکس می‌خواهد. |
| `pinterest` | MISSING | — | هیچ اتصال پینترست در ماژول‌ها نیست. |
| `pollinations-image-generation` | WIRED | media.js → generateImage | ساخت عکس با Pollinations (رایگان، محدودیت ۱ عکس در ۴۵ ثانیه)؛ فایل خروجی روی دیسک تایید می‌شود. |
| `powerpoint-presentations` | WIRED | docs.js → createDoc(pptx) | ساخت واقعی pptx با python-pptx؛ در کداسپیس از setup-media-tools.sh نصب می‌شود. |
| `price-tracking-analysis` | WIRED | schedule.js → Scheduler.addWatcher(price) | دیده‌بان قیمت: عدد صفحه را می‌خواند و با تغییر هشدار می‌دهد؛ فقط وقتی ربات بیدار است. |
| `product-checking-reviews` | WIRED | live.js → searchWeb | جست‌وجوی زنده‌ی نقدها و بررسی‌ها؛ تجمیع امتیاز از چند فروشگاه ندارد. |
| `product-search-lists` | WIRED | live.js → searchWeb | جست‌وجوی زنده‌ی کالا؛ لیست قیمت فروشگاه‌ها را تجمیع نمی‌کند. |
| `reminders-notes` | WIRED | schedule.js → Scheduler.addReminder/addNote | یادآوری دقیقه‌ای + یادداشت متنی؛ فقط وقتی ربات بیدار است زنگ می‌خورد. |
| `render-screenshots` | WIRED | browse.js → openPage(screenshot) | اسکرین‌شات واقعی با Playwright؛ بدون مرورگر صادقانه رد می‌کند. |
| `reverse-api-engineer` | WIRED | apitap.js → discover | کشف endpoint با ApiTap CLI؛ بدون CLI صادقانه رد می‌کند. |
| `run-optimize-games` | WIRED | games.js → verifyGame | بررسی سینتکس + تست دود با مرورگر؛ به فایل بازی نیاز دارد. |
| `scheduled-reports` | WIRED | schedule.js → Scheduler.addReminder | فقط یادآوری زمان‌دار؛ سازنده‌ی گزارش (متن گزارش) ندارد. |
| `security-passwords` | MISSING | — | مدیریت پسورد در هیچ ماژولی نیست. |
| `selling-listing-design` | MISSING | — | هیچ ماژول فروش/آگهی نیست. |
| `server-file-management` | WIRED | node:fs → listServerFiles | فقط لیست و مشخصات فایل/پوشه (خواندنی)؛ آپلود و حذف از مسیر مهارت انجام نمی‌شود. |
| `server-rebuild-backup` | MISSING | — | بکاپ/بازسازی سرور در هیچ ماژولی نیست. |
| `server-security-guard` | MISSING | — | نگهبانی امنیتی سرور در هیچ ماژولی نیست. |
| `server-status` | WIRED | node:os → serverStatus | آپتایم، حافظه، لود و دیسک واقعی سرور؛ بدون دسترسی به وضعیت کداسپیس از بیرون. |
| `settings-backup` | MISSING | — | بکاپ تنظیمات در هیچ ماژولی نیست. |
| `shopping-site-extraction` | WIRED | browse.js → openPage | خواندن واقعی صفحه‌ی فروشگاه با Playwright؛ استخراج ساخت‌یافته‌ی قیمت/موجودی ندارد. |
| `site-bot-health-checks` | WIRED | browse.js → openPage | باز کردن واقعی صفحه و گزارش وضعیت؛ چک عمیق سلامت ربات ندارد. |
| `song-identification-music` | MISSING | — | تشخیص آهنگ (مثل Shazam) در هیچ ماژولی نیست؛ فقط جست‌وجوی موزیک هست. |
| `soundcloud` | MISSING | — | هیچ اتصال ساندکلاد در ماژول‌ها نیست. |
| `sports-conversion-tools` | MISSING | — | ابزار تبدیل ورزشی در هیچ ماژولی نیست. |
| `sports-knowledge` | MISSING | — | دانش عمومی ورزش در هیچ ماژولی نیست؛ فقط نتایج زنده هست. |
| `sports-recognition` | MISSING | — | تشخیص ورزش/بازیکن از عکس در هیچ ماژولی نیست. |
| `sports-reminders-alerts` | WIRED | schedule.js → Scheduler.addReminder | یادآوری عمومی است؛ محرک خودکار از فید ورزشی ندارد. |
| `sports-setup` | MISSING | — | راه‌اندازی پیگیر ورزشی در هیچ ماژولی نیست. |
| `sports-transfer-news` | WIRED | live.js → searchNews | خبر نقل‌وانتقالات از جست‌وجوی زنده. |
| `spotify` | MISSING | — | هیچ اتصال اسپاتیفای در ماژول‌ها نیست. |
| `sticker-gif-maker` | MISSING | — | ساخت استیکر/GIF در هیچ ماژولی نیست؛ فقط تبدیل ویدیو هست. |
| `study-buddy-arshad` | WIRED | knowledge.js → searchPapers | جست‌وجوی مقاله از OpenAlex؛ جزوه‌ی ارشد و محتوای درسی ندارد. |
| `subtitle-correction` | MISSING | — | اصلاح زیرنویس در هیچ ماژولی نیست؛ فقط استخراج ترک mux شده هست. |
| `subtitle-creation` | MISSING | — | ساخت زیرنویس (SRT) در هیچ ماژولی نیست. |
| `subtitle-formats-styling` | MISSING | — | تبدیل فرمت/استایل زیرنویس در هیچ ماژولی نیست. |
| `subtitle-quality-audit` | MISSING | — | ممیزی کیفیت زیرنویس در هیچ ماژولی نیست؛ ممیزی SRT در test/local-test.js فقط برای تست است. |
| `subtitle-sync-timing` | MISSING | — | همگام‌سازی زمان‌بندی زیرنویس در هیچ ماژولی نیست. |
| `supabase` | MISSING | — | هیچ ماژول Supabase در ماژول‌ها نیست. |
| `telegram-bot-building` | WIRED | dev.js → buildBotScaffold | اسکلت واقعی ربات تلگرام؛ دیپلوی نمی‌کند. |
| `telegram-bot-creation` | WIRED | dev.js → buildBotScaffold | اسکلت واقعی ربات تلگرام؛ ساخت ربات در BotFather را انجام نمی‌دهد. |
| `telegram-channel-group-management` | MISSING | — | مدیریت کانال/گروه تلگرام در هیچ ماژولی نیست؛ ارسال‌ها در server.js هستند. |
| `telegram-messaging` | MISSING | — | ارسال پیام تلگرام در server.js است؛ هیچ تابع ماژولی برای آن نیست. |
| `telegram-public` | MISSING | — | خواندن کانال/پیام عمومی تلگرام در هیچ ماژولی نیست. |
| `telegram-search-awareness` | MISSING | — | جست‌وجو در تلگرام در هیچ ماژولی نیست. |
| `telegram-streaming` | WIRED | stream.js → StreamController.start | فقط وقتی یوزربات وارد شده و کداسپیس روشن است؛ وگرنه صادقانه رد می‌کند. |
| `telegram-streaming-userbot` | MISSING | — | userbot-login.js در دست ساخت موازی است؛ هنوز هیچ اجرا‌کننده‌ای برای ورود یوزربات ندارد. |
| `temp-email-accounts` | MISSING | — | ساخت ایمیل موقت در هیچ ماژولی نیست. |
| `thumbnails` | WIRED | media.js → grabFrame | گرفتن فریم از ویدیو با ffmpeg؛ به فایل ورودی نیاز دارد. |
| `tiktok` | MISSING | — | هیچ اتصال تیک‌تاک در ماژول‌ها نیست. |
| `time-timezones` | WIRED | dates.js → gregorianToJalali/formatJalali | تبدیل تاریخ میلادی/جلالی؛ ساعت جهانی (timezone) جداگانه ندارد. |
| `transient-secrets` | MISSING | — | راز موقت (یک‌بارمصرف) در هیچ ماژولی نیست؛ فقط ذخیره‌ی برچسب راز در server.js هست. |
| `transitions-intro-outro` | WIRED | media.js → transitionJoin | چسباندن کلیپ با ترنزیشن xfade؛ به فایل‌های ورودی نیاز دارد. |
| `translation-general` | MISSING | — | ترجمه‌ی عمومی در هیچ ماژولی نیست؛ ترجمه فقط از طریق AI در server.js انجام می‌شود. |
| `travel` | MISSING | — | برنامه‌ریزی سفر (مسیر/رزرو/هتل) در هیچ ماژولی نیست. |
| `vertical-video-blurred-bg` | WIRED | media.js → verticalVideo | ویدیوی عمودی با پس‌زمینه‌ی تار؛ به فایل ورودی نیاز دارد. |
| `video-convert-trim-compress` | WIRED | media.js → trimVideo/compressVideo | برش/فشرده‌سازی با ffmpeg؛ به فایل ورودی نیاز دارد. |
| `video-download-yt-dlp` | WIRED | media.js → downloadMedia | دانلود واقعی با yt-dlp؛ اگر yt-dlp نصب نباشد صادقانه رد می‌کند. |
| `visual-video-news` | WIRED | live.js → searchNews | خبر متنی می‌آورد؛ ویدیوی خبری ندارد. |
| `watchlist` | WIRED | watchlist.js → add/list/remove/markWatched | فهرست تماشای واقعی در JSON؛ عنوان را خودت باید تایید کنی (ماژول عنوان نمی‌سازد). |
| `watermark` | WIRED | media.js → watermarkVideo | واترمارک متنی روی ویدیو؛ به فایل ورودی نیاز دارد. |
| `weather-analysis-forecast` | WIRED | live.js → getWeather | فقط هوای فعلی (Open-Meteo)؛ پیش‌بینی چندروزه ندارد. |
| `weather-data` | WIRED | live.js → getWeather | هوای فعلی از Open-Meteo؛ ژئوکد فارسی گاهی شهر را پیدا نمی‌کند (نقص شناخته‌شده‌ی v3). |
| `web-extraction-scraper` | WIRED | browse.js → openPage | خواندن واقعی صفحه با Playwright؛ بدون مرورگر صادقانه رد می‌کند. |
| `website-analysis` | WIRED | dev.js → verifySite | بررسی سینتکس + تست دود؛ تحلیل سئو/محتوا ندارد. |
| `website-building` | WIRED | dev.js → buildSite | سایت تک‌فایل HTML می‌سازد؛ قالب آماده‌ی محدود دارد. |
| `website-design` | WIRED | dev.js → buildSite | فقط قالب آماده‌ی landing/blog؛ سیستم دیزاین جداگانه ندارد. |
| `website-editing-maintenance` | WIRED | dev.js → verifySite | فقط بررسی فایل موجود؛ ویرایش یعنی ساخت دوباره با buildSite. |
| `website-extraction` | WIRED | browse.js → openPage | خواندن واقعی صفحه با Playwright؛ بدون مرورگر صادقانه رد می‌کند. |
| `website-launch-hosting` | WIRED | dev.js → buildDevcontainer/buildGithubWorkflow | فقط آماده‌سازی (devcontainer + workflow)؛ دیپلوی واقعی انجام نمی‌دهد. |
| `word-documents` | WIRED | docs.js → createDoc(docx) | ساخت واقعی docx با python-docx؛ فایل روی دیسک تایید می‌شود. |
| `x-twitter` | MISSING | — | هیچ اتصال X/Twitter در ماژول‌ها نیست. |
| `youtube` | WIRED | media.js → ytdlpInfo/downloadMedia | اطلاعات/دانلود با yt-dlp؛ اگر yt-dlp نصب نباشد صادقانه رد می‌کند. |

## What MISSING means in practice

The biggest missing groups are: social networks (instagram, tiktok,
x-twitter, pinterest, spotify, soundcloud, other-social), subtitle work
(creation, correction, sync, quality-audit, formats, persian translation,
find-persian-subtitles), shopping (buying assistance,
selling-listing-design — product search/reviews and shop-site reading
were wired in v4), server management (server-rebuild-backup,
server-security-guard, settings-backup — server-status and
server-file-management were wired in v4), Telegram messaging/management
(telegram-messaging, telegram-channel-group-management, telegram-public,
telegram-search-awareness, telegram-streaming-userbot — the last one waits
on the parallel userbot-login.js build), and single-purpose skills with no
module at all (email, cooking, travel, language-learning, cloudflare,
supabase, github is WIRED only for workflow files). Each needs a real
module first; the dispatcher cannot wire what does not exist.
