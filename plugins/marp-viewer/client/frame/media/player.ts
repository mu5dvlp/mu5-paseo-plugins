// video と audio が共有する「押してから読み込む」プレイヤー (ページ内の JS)
export const PLAYER_SOURCE = String.raw`function mountPlayer(el, ctx) {
  var box = document.createElement("span");
  box.className = "mv-player mv-" + el.tagName.toLowerCase();
  el.parentNode.insertBefore(box, el);
  box.appendChild(el);
  el.removeAttribute("controls");
  el.preload = "none";
  var size = ctx.asset.size >= 1048576 ? (ctx.asset.size / 1048576).toFixed(ctx.asset.size >= 10485760 ? 0 : 1) + " MB" : Math.max(1, Math.round(ctx.asset.size / 1024)) + " KB";
  var label = "▶ 読み込んで再生 (" + size + ")";
  var button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  box.appendChild(button);
  var alive = true;
  ctx.onProgress(function (ratio) { if (button.disabled) button.textContent = "読み込み中 " + Math.floor(ratio * 100) + "%"; });
  button.addEventListener("click", function () {
    button.disabled = true;
    button.textContent = "読み込み中 0%";
    ctx.requestUrl().then(function (url) {
      if (!alive) return;
      el.src = url;
      el.controls = true;
      button.remove();
      // 読み込みに時間がかかるとブラウザが自動再生を拒むことがある。そのときは再生ボタンを押してもらう
      var playing = el.play();
      if (playing) playing.catch(function () {});
    }, function () {
      button.disabled = false;
      button.textContent = "読み込めませんでした。もう一度 " + label;
    });
  });
  return function () { alive = false; el.pause(); el.removeAttribute("src"); };
}`;
