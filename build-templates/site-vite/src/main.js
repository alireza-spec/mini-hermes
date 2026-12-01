import './style.css';

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const toFa = (n) => String(n).replace(/\d/g, (d) => FA_DIGITS[d]);

let count = 0;
const btn = document.querySelector('#count-btn');
if (btn) {
  btn.addEventListener('click', () => {
    count += 1;
    btn.textContent = `شمارنده: ${toFa(count)}`;
  });
}
console.log('{{TITLE}} — site ready');
