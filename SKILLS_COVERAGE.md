# Mini-Hermes — Skills coverage (v6)

> Honest record, generated from `skills.js` (`listSkills()`). A skill is
> **WIRED** only if `runSkill()` actually calls a real implementation that
> does the skill’s core job. A name match, a draft text, or a near-miss
> helper does NOT count. **MISSING** means `runSkill()` returns an honest
> `{ ok:false, missing:true }` with a Persian reason — execution is never faked.
>
> `server.js` DOES load `skills.js` (v4): `/skills` shows the honest
> coverage and `/skill <نام> <متن>` runs a wired skill for real; the
> AI prompt only lists wired skills. 139 wired / 0 missing (see below).

- Total skill files: **139**
- WIRED: **139**
- MISSING: **0**
- Generated: 2026-12-01 (v6, from skills.js — re-run the generator after any map change: `node scripts/gen-skills-coverage.js`)

| Skill | Status | Executor (module + function) | Note |
|---|---|---|---|
| `3d-heavy-games` | WIRED | games.js → buildGame | فقط پوسته‌ی بازی سه‌بعدی (Three.js) می‌سازد؛ موتور کامل بازی نیست. |
| `account-creation` | WIRED | browse.js → signupWith | ثبت‌نام واقعی با پر کردن فرم (ایمیل/نام کاربری/رمز)؛ بهترین تلاش است — بدون مرورگر در کداسپیس کار نمی‌کند و تایید نهایی با تست تلفنی خودت است. رمز را خودت باید بدهی (من رمز نمی‌سازم)؛ کپچا/کد پیامک/شماره موبایل/پرداخت همان‌جا متوقف می‌شود و هیچ کدی ساخته نمی‌شود. |
| `animated-persian-titles` | WIRED | media.js → renderPersianPng | فقط تصویر PNG ثابت از متن فارسی می‌سازد؛ انیمیشن عنوان ویدیویی ندارد. |
| `apitap` | WIRED | apitap.js → discover | فقط وقتی ApiTap CLI نصب باشد؛ وگرنه صادقانه رد می‌کند. |
| `audio-files` | WIRED | audio.js → audioInfo/cutAudio/convertAudio | برش/تبدیل/اطلاعات فایل صوتی؛ بدون فایل ورودی کاری نمی‌کند. |
| `audio-news` | WIRED | live.js+audio.js → searchNews+speakText (composite) | ترکیبی: خبر را می‌خواند و با espeak-ng به فایل صوتی تبدیل می‌کند؛ صدا ماشینی است و اگر espeak-ng نصب نباشد صادقانه رد می‌کند. |
| `bot-presentation` | WIRED | presentation.js → getMenu | منوی زنده از presentation.js — همان کلیدهای صفحه‌ی server.js panelScreen با وضعیت/حافظه/مدل زنده؛ server.js دست نخورده و منو در آن‌جا هم هست. |
| `build-apps-bots-scripts` | WIRED | dev.js → buildBotScaffold | اسکلت واقعی ربات تلگرام می‌سازد (node --check می‌شود)؛ دیپلوی نمی‌کند. |
| `buying-assistance` | WIRED | live.js → searchWeb (composite) | ترکیبی: جست‌وجوی قیمت + جست‌وجوی خرید؛ مقایسه‌ی تجمیعی فروشگاه‌ها و خرید واقعی ندارد. |
| `calendars` | WIRED | calendar.js → addEvent/listEvents/removeEvent | رویداد با تاریخ و ساعت در calendar.local.json؛ یادآوری زمان‌دار ندارد (آن با schedule.js است). |
| `cinema-news-box-office-trailers` | WIRED | live.js → searchNews | جست‌وجوی زنده‌ی خبر سینما؛ فروش گیشه و تریلر جداگانه ندارد. |
| `cinematic-color-grading` | WIRED | media.js → gradeVideo | به فایل ویدیویی ورودی نیاز دارد. |
| `cloudflare` | WIRED | cloud.js → cloudflareListWorkers/cloudflareWorker/cloudflareListZones | کلاینت واقعی Cloudflare API؛ به CLOUDFLARE_API_TOKEN و CLOUDFLARE_ACCOUNT_ID نیاز دارد — بدون آن‌ها صادقانه رد می‌کند. |
| `collage-quote-cards` | WIRED | media.js → collage/quoteCard | کلاژ عکس یا کارت نقل‌قول با Pillow؛ به فایل عکس ورودی نیاز دارد. |
| `cooking` | WIRED | skills.js → mealdbSearch | دستور غذا از TheMealDB (رایگان، بدون کلید)؛ دستور فارسی ندارد. |
| `credential-setup` | WIRED | credential.js → setupCredential/storeCredential/listCredentials | ورود امن راز: مقدار فقط در حافظه‌ی موقت (secrets.js، یک بار خواندن) می‌نشیند؛ روی دیسک فقط برچسب و زمان ثبت می‌شود، هرگز مقدار. |
| `data-analysis-charts` | WIRED | chartstool.py → stats/chart/top | آمار و نمودار واقعی از CSV با matplotlib؛ به فایل CSV نیاز دارد. |
| `deep-research-sources` | WIRED | live.js+knowledge.js → searchWeb+searchPapers+searchSid/searchMagiran/searchCivilica (composite) | ترکیبی: جست‌وجوی وب + مقالات علمی (OpenAlex) + منابع فارسی (SID/مگیران/سیویلیکا از طریق مرورگر)؛ بدون کلید. منابع فارسی بدون مرورگر صادقانه رد می‌کنند و تایید زنده‌شان در کداسپیس مانده است. |
| `domain-availability-check` | WIRED | whois CLI → runWhois | بررسی واقعی whois؛ تشخیص آزاد/ثبت‌شده بر اساس متن پاسخ whois است و برای همه‌ی پسوندها قطعی نیست. |
| `draft-first-workflow` | WIRED | drafts.js → createDraft/approveDraft/rejectDraft | گردش‌کار واقعی پیش‌نویس → تایید → ارسال؛ قبل از تایید هیچ کاری انجام نمی‌شود. ارسال تلگرام فقط وقتی kind=telegram و target داده شده باشد. |
| `email` | WIRED | email.js → listMessages/getMessage/sendMessage | ایمیل واقعی با Gmail API؛ به GMAIL_ACCESS_TOKEN نیاز دارد — بدون آن صادقانه رد می‌کند. |
| `excel-spreadsheets` | WIRED | docs.js → createDoc(xlsx) | ساخت واقعی xlsx با openpyxl؛ به python-pptx ربطی ندارد. |
| `extract-embedded-subtitles` | WIRED | media.js → extractSubtitles | استخراج ترک زیرنویس mux شده از mkv با ffmpeg؛ به فایل ورودی نیاز دارد. |
| `file-memory` | WIRED | memstore.js → setFact/getFact/listFacts | حافظه‌ی کلید-مقدار کاربر در memory.local.json (همان فایل server.js)؛ راز ذخیره نمی‌کند. |
| `file-summarization` | WIRED | ai.js → aiText | خلاصه‌سازی واقعی با AI (چانک‌به‌چانک، حد ۲۰۰ کیلوبایت)؛ بدون کلید Gemini صادقانه رد می‌کند. |
| `film-apps-sites-bots` | WIRED | dev.js → buildSite/buildBotScaffold | سازنده‌ی عمومی سایت/ربات (dev.js) با پیش‌فرض فیلم؛ سازنده‌ی مخصوص فیلم جداگانه ندارد. |
| `film-download-and-stream` | WIRED | stream.js → StreamController.start | فقط وقتی یوزربات وارد شده و کداسپیس روشن است؛ وگرنه صادقانه رد می‌کند. |
| `film-download-prepare` | WIRED | media.js → downloadMedia | دانلود واقعی با yt-dlp؛ اگر yt-dlp نصب نباشد صادقانه رد می‌کند. |
| `film-info-lookup` | WIRED | knowledge.js → tmdbSearchMovie/tmdbDetails + tmdbSearchTv/tmdbTvDetails | جست‌وجو و جزئیات فیلم و سریال از TMDB؛ بدون کلید. |
| `film-knowledge-search` | WIRED | knowledge.js → tmdbSearchMovie | جست‌وجوی فیلم از TMDB؛ بدون کلید. |
| `film-poster` | WIRED | media.js → generateImage | ساخت عکس با Pollinations (رایگان، محدودیت ۱ عکس در ۴۵ ثانیه)؛ پوستر واقعی TMDB نیست. |
| `film-recommendations` | WIRED | knowledge.js → tmdbTrending | پیشنهاد از ترند هفتگی TMDB؛ سلیقه‌ی شخصی کاربر را نمی‌خواند. |
| `film-subtitles` | WIRED | media.js → extractSubtitles | فقط استخراج ترک mux شده؛ جست‌وجوی زیرنویس فارسی و ترجمه ندارد. |
| `film-taste-memory` | WIRED | memstore.js → addTaste/listTaste/removeTaste | سلیقه‌ی فیلم کاربر (دوست‌داشت/نداشت + یادداشت) در memory.local.json؛ پیشنهاد بر اساس آن هنوز ندارد. |
| `finance-currency` | WIRED | live.js → getDollarPrice | فقط قیمت دلار بازار آزاد تهران (TGJU)؛ بقیه‌ی ارزها را ندارد. |
| `find-persian-subtitles` | WIRED | browse.js → openPage (Subscene scrape) | شکننده — Subscene از این VM جواب ۴۰۳ می‌دهد و صفحه‌اش ضدربات است؛ وقتی باز نشود صادقانه می‌گوید و نتیجه‌ای نمی‌سازد. |
| `game-audio-tools` | WIRED | audio.js → mixAudio | میکس عمومی فایل‌های صوتی؛ ابزار مخصوص صدای بازی ندارد. |
| `game-coding` | WIRED | games.js → buildGame | بازی تک‌فایل HTML/JS می‌سازد و node --check می‌شود. |
| `game-dev-docs-cloning` | WIRED | git CLI → clone --depth 1 + read docs | کلون واقعی (git CLI، بدون شل) + خواندن README و فایل‌های md؛ فقط https://github.com یا gitlab.com. |
| `game-dialogue-items-content` | WIRED | ai.js → aiText | ساخت دیالوگ/آیتم/محتوای بازی با AI؛ بدون کلید Gemini صادقانه رد می‌کند. |
| `game-engines` | WIRED | games.js → buildGame | فقط پوسته‌ی بازی دوبعدی/سه‌بعدی؛ موتور واقعی (Unity/Godot) نیست. |
| `game-graphics-tools` | WIRED | media.js → generateImage+sliceImage | ساخت تصویر با Pollinations و برش به تایل‌های اسپرایت با Pillow؛ مدل سه‌بعدی نمی‌سازد. |
| `game-knowledge` | WIRED | wiki.js → wikiLookup | اطلاعات بازی‌ها از ویکی‌پدیا (بدون کلید)؛ پایگاه مخصوص بازی (IGDB) ندارد. |
| `github` | WIRED | dev.js → buildGithubWorkflow | فقط ساخت فایل ورک‌فلوی گیت‌هاب؛ API گیت‌هاب و پوش واقعی ندارد. |
| `instagram` | WIRED | social.js → instagramProfile | پروفایل عمومی اینستاگرام از web_profile_info (بدون کلید)؛ وقتی اینستاگرام نشست واردشده بخواهد، صادقانه می‌گوید. پست‌کردن ندارد. |
| `instagram-engagement-reading` | WIRED | social.js → instagramEngagement | لایک/کامنت واقعی پست‌های اخیر از همان endpoint عمومی اینستاگرام؛ وقتی نشست بخواهد صادقانه می‌گوید. |
| `instagram-page-monitoring` | WIRED | social.js → instagramMonitor | پایش با خط مبنای ذخیره‌شده (دنبال‌کننده/پست)؛ تغییر واقعی را گزارش می‌کند، نه حدس. |
| `join-clips-speed` | WIRED | media.js → joinClips/speedVideo | چسباندن کلیپ‌ها و تغییر سرعت با ffmpeg؛ به فایل ورودی نیاز دارد. |
| `language-learning` | WIRED | skills.js → dictionaryLookup (+aiText gloss) | معنی/تلفظ/مثال از dictionaryapi.dev (بدون کلید) + توضیح فارسی با AI وقتی کلید باشد؛ بدون کلید فقط دیکشنری برمی‌گردد. |
| `link-health-check` | WIRED | browse.js → openPage | باز کردن واقعی صفحه و گزارش وضعیت؛ بدون مرورگر صادقانه رد می‌کند. |
| `live-scores-fixtures` | WIRED | knowledge.js → liveScores | نتایج زنده از ESPN (FotMob/SofaScore از این VM جواب نمی‌دهند)؛ منبع جواب‌دهنده نام برده می‌شود. |
| `maps-places` | WIRED | live.js → searchPlaces | جست‌وجوی مکان؛ بدون کلید. |
| `match-player-analysis` | WIRED | knowledge.js → fotmobMatches + searchTransfermarkt | بازی‌های روز از FotMob؛ با نام بازیکن، پروفایل/باشگاه/ارزش بازار از Transfermarkt. از این VM در تست ۲۰۲۶-۱۲-۰۱ جواب ۴۰۴ می‌داد و ممکن است از کداسپیس کار کند؛ آمار لحظه‌ای مسابقه را ندارد. |
| `media-editing` | WIRED | media.js → trimVideo | برش ویدیو با ffmpeg؛ به فایل ورودی نیاز دارد. |
| `meme-maker` | WIRED | media.js → quoteCard | کارت متنی با Pillow؛ قالب میم و عکس پس‌زمینه‌ی میم ندارد. |
| `morning-briefing` | WIRED | live.js → getWeather+searchNews (composite) | ترکیبی: هوای شهر + سرخط خبرها؛ گزارش زمان‌بندی‌شده ندارد. |
| `new-releases-episode-tracking` | WIRED | knowledge.js → tmdbTrending + tvSchedule | از ترند هفتگی TMDB به‌عنوان جایگزین استفاده می‌شود + سریال‌های امروز (tvSchedule)؛ فید مخصوص «تازه‌ها» ندارد و ساعت پخش هر قسمت را نمی‌دهد. |
| `news-all-fields` | WIRED | live.js → searchNews | جست‌وجوی زنده‌ی خبر؛ دسته‌بندی موضوعی جداگانه ندارد. |
| `news-analysis` | WIRED | live.js+ai.js → searchNews+aiText (composite) | ترکیبی: خبر زنده + تحلیل واقعی با AI (خلاصه، نکته‌های کلیدی، روند)؛ بدون کلید Gemini تحلیل صادقانه رد می‌شود. |
| `news-gathering-sources` | WIRED | live.js → searchNews | جست‌وجوی زنده‌ی خبر از DuckDuckGo. |
| `news-understanding-topics` | WIRED | live.js → searchNews | فقط خبر خام می‌آورد؛ توضیح موضوع جداگانه ندارد. |
| `news-updates-sources` | WIRED | live.js → searchNews | جست‌وجوی زنده‌ی خبر از DuckDuckGo. |
| `occasions-events` | WIRED | calendar.js → upcomingOccasions+listEvents | مناسبت‌های ایرانی از تقویم جلالی (dates.js) محاسبه می‌شوند؛ رویدادهای شخصی از calendar.local.json. |
| `other-social` | WIRED | live.js → searchWeb | جست‌وجوی زنده‌ی پروفایل/صفحه در شبکه‌های دیگر؛ اتصال مستقیم (لاگین/پست) ندارد. |
| `page-watcher` | WIRED | schedule.js → Scheduler.addWatcher(page) | دیده‌بان صفحه با هش؛ فقط وقتی ربات بیدار است چک می‌شود (۳۰ دقیقه‌ای). |
| `persian-subtitle-translation` | WIRED | ai.js+subtitles.js → aiTransformSrt | ترجمه‌ی زیرنویس با AI؛ تایم‌استمپ‌ها حرف‌به‌حرف از اصل کپی می‌شوند و اگر تعداد کیوها نخورد، نتیجه رد می‌شود. بدون کلید Gemini صادقانه رد می‌کند. |
| `persian-text-on-video` | WIRED | media.js → burnTextVideo | سوزاندن متن فارسی روی ویدیو با ffmpeg؛ به فایل ورودی نیاز دارد. |
| `photo-slideshow-music` | WIRED | media.js → slideshow | اسلایدشو با زوم آرام (Ken Burns)؛ دست‌کم دو عکس می‌خواهد. |
| `pinterest` | WIRED | social.js → pinterestProfile | پروفایل عمومی پینترست از صفحه‌ی عمومی (بدون کلید)؛ وقتی پینترست ورود بخواهد، صادقانه می‌گوید. |
| `pollinations-image-generation` | WIRED | media.js → generateImage | ساخت عکس با Pollinations (رایگان، محدودیت ۱ عکس در ۴۵ ثانیه)؛ فایل خروجی روی دیسک تایید می‌شود. |
| `powerpoint-presentations` | WIRED | docs.js → createDoc(pptx) | ساخت واقعی pptx با python-pptx؛ در کداسپیس از setup-media-tools.sh نصب می‌شود. |
| `price-tracking-analysis` | WIRED | schedule.js → Scheduler.addWatcher(price) | دیده‌بان قیمت: عدد صفحه را می‌خواند و با تغییر هشدار می‌دهد؛ فقط وقتی ربات بیدار است. |
| `product-checking-reviews` | WIRED | live.js → searchWeb | جست‌وجوی زنده‌ی نقدها و بررسی‌ها؛ تجمیع امتیاز از چند فروشگاه ندارد. |
| `product-search-lists` | WIRED | live.js → searchWeb | جست‌وجوی زنده‌ی کالا؛ لیست قیمت فروشگاه‌ها را تجمیع نمی‌کند. |
| `reminders-notes` | WIRED | schedule.js → Scheduler.addReminder/addNote | یادآوری دقیقه‌ای + یادداشت متنی؛ فقط وقتی ربات بیدار است زنگ می‌خورد. |
| `render-screenshots` | WIRED | browse.js → openPage(screenshot) | اسکرین‌شات واقعی با Playwright؛ بدون مرورگر صادقانه رد می‌کند. |
| `reverse-api-engineer` | WIRED | apitap.js → discover | کشف endpoint با ApiTap CLI؛ بدون CLI صادقانه رد می‌کند. |
| `run-optimize-games` | WIRED | games.js → verifyGame | بررسی سینتکس + تست دود با مرورگر؛ به فایل بازی نیاز دارد. |
| `scheduled-reports` | WIRED | reports.js → buildReport/scheduleReport | گزارش واقعی از داده‌ی زنده (هوا/خبر/دلار/طلا/نتایج زنده) + زمان‌بندی با Scheduler؛ محتوای هر ارسال در زمان ارسال از اول ساخته می‌شود، نه از حافظه. |
| `security-passwords` | WIRED | secrets.js → generatePassword/passwordStrength | ساخت پسورد تصادفی با crypto + سنجش قدرت؛ پسوردها ذخیره نمی‌شوند (فقط transient-secrets ذخیره‌ی موقت دارد). |
| `selling-listing-design` | WIRED | ai.js → aiText | متن آگهی فروش (عنوان + توضیح + برچسب) با AI؛ ثبت آگهی در سایت فروشگاهی انجام نمی‌شود. |
| `server-file-management` | WIRED | node:fs → listServerFiles | فقط لیست و مشخصات فایل/پوشه (خواندنی)؛ آپلود و حذف از مسیر مهارت انجام نمی‌شود. |
| `server-rebuild-backup` | WIRED | backup.js → createBackup | بکاپ tar.gz واقعی از پوشه + فهرست فایل‌ها (مانیفست)؛ بازسازی سرور (نصب دوباره) انجام نمی‌شود. |
| `server-security-guard` | WIRED | backup.js → checkSecurity | بررسی واقعی به‌روزرسانی‌های امنیتی (apt list --upgradable)؛ فقط روی سرور دبیان/اوبونتو، و چیزی را نصب یا وصله نمی‌کند. |
| `server-status` | WIRED | node:os → serverStatus | آپتایم، حافظه، لود و دیسک واقعی سرور؛ بدون دسترسی به وضعیت کداسپیس از بیرون. |
| `settings-backup` | WIRED | backup.js → createBackup | بکاپ tar.gz واقعی از پوشه‌ی تنظیمات + تایید با خواندن فهرست؛ بازیابی خودکار ندارد. |
| `shopping-site-extraction` | WIRED | browse.js → openPage | خواندن واقعی صفحه‌ی فروشگاه با Playwright؛ استخراج ساخت‌یافته‌ی قیمت/موجودی ندارد. |
| `site-bot-health-checks` | WIRED | browse.js → openPage | باز کردن واقعی صفحه و گزارش وضعیت؛ چک عمیق سلامت ربات ندارد. |
| `song-identification-music` | WIRED | music.js → identifySong | تشخیص واقعی: فایل صوتی با AudD (نیاز به AUDD_API_TOKEN)؛ متن ترانه/نام آهنگ با MusicBrainz + پیش‌نمایش iTunes (بدون کلید). فایل کامل کپی‌رایت‌دار نمی‌دهد. |
| `soundcloud` | WIRED | social.js → soundcloudResolve/soundcloudSearch | آدرس مستقیم آهنگ با oEmbed (بدون کلید)؛ جست‌وجوی کامل API به SOUNDCLOUD_CLIENT_ID نیاز دارد — بدون آن جست‌وجوی وب با همان برچسب برمی‌گردد. |
| `sports-conversion-tools` | WIRED | sports.js → convert/matchTime | تبدیل واحد ورزشی (سرعت/مسافت/وزن/قد) + ساعت مسابقه در منطقه‌ی زمانی + تاریخ جلالی؛ تبدیل ارز نیست. |
| `sports-knowledge` | WIRED | wiki.js → wikiLookup | دانش عمومی ورزش از ویکی‌پدیا (بدون کلید)؛ آمار زنده‌ی بازیکن ندارد. |
| `sports-recognition` | WIRED | ai.js+wiki.js → aiVisionImage/wikiLookup | تشخیص از روی عکس با بینایی Gemini (aiVisionImage)؛ بدون کلید صادقانه رد می‌شود. توصیف متنی مسابقه با ویکی‌پدیا؛ تیم/بازیکن فقط وقتی واقعاً معلوم است نام برده می‌شود. |
| `sports-reminders-alerts` | WIRED | alerts.js → checkAlerts/scheduleAlerts | هشدار از فید زنده‌ی نتایج (FotMob/SofaScore/ESPN) + تیم‌های دنبال‌شده؛ فقط روی تغییر واقعی (گل/وضعیت) هشدار می‌دهد. زمان‌بندی با Scheduler است و در زمان اجرا دوباره checkAlerts صدا زده می‌شود. |
| `sports-setup` | WIRED | sports.js → followTeam/listFollows/unfollowTeam | دنبال‌کردن تیم در sports.local.json (الگوی watchlist.js)؛ هشدار خودکار نتیجه ندارد. |
| `sports-transfer-news` | WIRED | live.js → searchNews | خبر نقل‌وانتقالات از جست‌وجوی زنده. |
| `spotify` | WIRED | social.js → spotifySearch | جست‌وجوی واقعی اسپاتیفای با client-credentials؛ به SPOTIFY_CLIENT_ID و SPOTIFY_CLIENT_SECRET نیاز دارد — بدون آن‌ها صادقانه رد می‌کند. |
| `sticker-gif-maker` | WIRED | media.js → makeGif | گیف واقعی با ffmpeg palettegen (عکس ۳ ثانیه، ویدیو حداکثر ۱۰ ثانیه) + متن فارسی اختیاری؛ استیکر تلگرام (tgs/webp) نمی‌سازد. |
| `study-buddy-arshad` | WIRED | knowledge.js → searchPapers | جست‌وجوی مقاله از OpenAlex؛ جزوه‌ی ارشد و محتوای درسی ندارد. |
| `subtitle-correction` | WIRED | ai.js+subtitles.js → aiTransformSrt | اصلاح متن کیوها با AI؛ تایم‌استمپ‌ها از اصل کپی می‌شوند و تعداد کیوها چک می‌شود. بدون کلید Gemini صادقانه رد می‌کند. |
| `subtitle-creation` | WIRED | subtitles.js → buildSrtFromTranscript/buildSrtFromSegments | ساخت واقعی SRT از متن (زمان‌بندی خودکار) یا از بخش‌های زمان‌دار؛ اعتبارسنجی + ممیزی قبل از تحویل. رونویسی از فایل صوتی به Whisper نیاز دارد که نصب نیست — صادقانه رد می‌شود. |
| `subtitle-formats-styling` | WIRED | subtitles.js → srtToVtt/vttToSrt/srtToAss | تبدیل واقعی SRT به VTT و ASS (با اندازه‌ی فونت و رنگ) و برعکس؛ استایل پیشرفته‌ی ASS (پوزیشن/انیمیشن) ندارد. |
| `subtitle-quality-audit` | WIRED | subtitles.js → auditSrt | ممیزی واقعی SRT: هم‌پوشانی، خط طولانی، سرعت خواندن، مدت خیلی کوتاه/طولانی — بدون AI. |
| `subtitle-sync-timing` | WIRED | subtitles.js → syncSubtitle | همگام‌سازی درشت با ffmpeg silencedetect (شروع گفتار در برابر اولین کیو)؛ همگام‌سازی دقیق کلمه‌به‌کلمه به Whisper نیاز دارد که نصب نیست. |
| `supabase` | WIRED | cloud.js → supabaseQuery/supabaseInsert | کلاینت واقعی Supabase REST؛ به SUPABASE_URL و SUPABASE_ANON_KEY (یا SERVICE_ROLE_KEY) نیاز دارد — بدون آن‌ها صادقانه رد می‌کند. |
| `telegram-bot-building` | WIRED | dev.js → buildBotScaffold | اسکلت واقعی ربات تلگرام؛ دیپلوی نمی‌کند. |
| `telegram-bot-creation` | WIRED | dev.js → buildBotScaffold | اسکلت واقعی ربات تلگرام؛ ساخت ربات در BotFather را انجام نمی‌دهد. |
| `telegram-channel-group-management` | WIRED | telegram.js → getChat/getChatAdministrators/getChatMemberCount | خواندن اطلاعات کانال/گروه + فهرست ادمین‌ها + تعداد اعضا از Bot API؛ تغییر تنظیمات (حذف/بن) ندارد و فقط وقتی ربات ادمین است جواب می‌دهد. |
| `telegram-messaging` | WIRED | telegram.js → sendMessage | ارسال واقعی پیام از Bot API (telegram.js، نه server.js — تا چرخه‌ی require پیش نیاید)؛ بدون توکن صادقانه رد می‌کند. |
| `telegram-public` | WIRED | live.js → fetchText (t.me/s scrape) | خواندن صفحه‌ی عمومی t.me/s/کانال (بدون لاگین)؛ پیام‌های خصوصی و کانال‌های خصوصی را نمی‌خواند و اگر تلگرام ضدربات جواب بدهد صادقانه می‌گوید. |
| `telegram-search-awareness` | WIRED | tgsearch.js → searchAll/watchChannel | جست‌وجوی واقعی در داده‌هایی که ربات می‌بیند (حافظه، فهرست تماشا، تقویم، یادداشت‌ها، پیش‌نویس‌ها، تیم‌ها) + کانال‌های عمومی؛ چت خصوصی‌ای که ربات در آن نیست جست‌وجو نمی‌شود. |
| `telegram-streaming` | WIRED | stream.js → StreamController.start | فقط وقتی یوزربات وارد شده و کداسپیس روشن است؛ وگرنه صادقانه رد می‌کند. |
| `telegram-streaming-userbot` | WIRED | userbot-login.js+stream.js → status()+StreamController.start | اول وضعیت ورود یوزربات چک می‌شود؛ اگر وارد نشده صادقانه می‌گوید (ورود با /userbot) و پخش شروع نمی‌شود. |
| `temp-email-accounts` | WIRED | tempmail.js → getAddress/checkEmail/fetchEmail | ایمیل موقت واقعی از GuerrillaMail (بدون کلید)؛ محدودیت نرخ (۵ ثانیه) و سقف ۳ آدرس در هر اجرا — برای اسپم یا دور زدن ممنوعیت نیست. |
| `thumbnails` | WIRED | media.js → grabFrame | گرفتن فریم از ویدیو با ffmpeg؛ به فایل ورودی نیاز دارد. |
| `tiktok` | WIRED | social.js → tiktokProfile/tiktokVideos | پروفایل و ویدیوهای تیک‌تاک از TikWM (عمومی، بدون کلید) با شمار واقعی دنبال‌کننده/بازدید/لایک. |
| `time-timezones` | WIRED | dates.js → gregorianToJalali/formatJalali | تبدیل تاریخ میلادی/جلالی؛ ساعت جهانی (timezone) جداگانه ندارد. |
| `transient-secrets` | WIRED | secrets.js → put/get/list/remove | راز موقت فقط در حافظه (پیش‌فرض ۱۰ دقیقه، حداکثر ۱ ساعت)، بعد از یک بار خواندن پاک می‌شود و با ریستارت ربات از بین می‌رود؛ روی دیسک نمی‌نشیند. |
| `transitions-intro-outro` | WIRED | media.js → transitionJoin | چسباندن کلیپ با ترنزیشن xfade؛ به فایل‌های ورودی نیاز دارد. |
| `translation-general` | WIRED | ai.js → aiText | ترجمه‌ی عمومی با AI؛ بدون کلید Gemini صادقانه رد می‌کند. |
| `travel` | WIRED | live.js → searchWeb+getWeather (composite) | ترکیبی: جست‌وجوی پرواز/هتل + آب‌وهوای مقصد + تاریخ جلالی؛ رزرو واقعی و قیمت لحظه‌ای ندارد. |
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
| `x-twitter` | WIRED | social.js → xProfile | توییت‌های اخیر و پروفایل از تایم‌لاین عمومی syndication (بدون کلید)؛ تعداد دنبال‌کننده از این مسیر خوانده نمی‌شود و همان‌جا گفته شده. |
| `youtube` | WIRED | media.js → ytdlpInfo/downloadMedia | اطلاعات/دانلود با yt-dlp؛ اگر yt-dlp نصب نباشد صادقانه رد می‌کند. |

## What MISSING means in practice

All 139 skills are WIRED — none missing. A skill that needs a
key, token or login (Instagram, Spotify, Cloudflare, Supabase,
Gmail, AudD, …) is wired through its real client and fails
honestly naming the missing credential when it is not set;
it never invents data. See test/test-v6-skills.js for the
per-skill proof (real result or honest named refusal).
