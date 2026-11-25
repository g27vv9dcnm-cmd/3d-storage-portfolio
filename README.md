# 3D storage — 部屋を3Dにして、しまった物を探せるWebアプリ

**「ハサミ、どこにしまったっけ？」を、3Dの部屋で解決する。**
自分の部屋を3Dで作り、棚や引き出しに入れた物を登録しておくと、名前で検索したときに
その家具の引き出しが3Dの中で開いて、しまった場所を見せてくれます。

▶ **デモ:** https://g27vv9dcnm-cmd.github.io/3d-storage-portfolio/ （サンプルの部屋で、登録・検索・編集をそのまま試せます）

![パソコンで「ハサミ」を検索したところ。デスクの引き出しが開いて光る](docs/screenshots/pc-search-reveal.jpg)

| スマホ: 部屋の全体 | スマホ: 検索して引き出しを開く |
|---|---|
| <img src="docs/screenshots/phone-room.jpg" width="260" alt="スマホで部屋全体を見た画面"> | <img src="docs/screenshots/phone-search-reveal.jpg" width="260" alt="スマホで検索して引き出しが開いた画面"> |

## 作った理由

物が多いと「どこにしまったか」を忘れてしまいます。メモやリストでは場所が思い浮かびにくいので、
**実際の部屋と同じ見た目の3Dで、場所そのものを見せる**ことにしました。
使い方は「パソコンで部屋を作る → スマホで探す」を想定しています。

## できること

- **3Dの部屋** — 幅・奥行き・天井の高さを入れて部屋を作る。ドア（7種類）・窓（3種類）も置ける
- **部屋の形を3Dで直す** — 角や壁の丸いつまみを引いて形を変える。壁を押し出して部屋を広げる、角を斜めに切る、斜めの天井・下がり天井もつくれる。「元に戻す・やり直す」つき
- **ドアと窓をつかんで動かす** — 3Dでドアや窓をつかんで壁ぞいに動かし、ふちを引いて大きさを変える
- **家具を置く** — 押し入れ・本棚・タンス・食器棚など、実際の家でよく使う家具 **93種類**から選ぶ。家具のつまみ（前後左右上）を引いて、その面だけ伸ばしたり縮めたりできる。家具の上や棚の中に、別の収納を重ねることもできる
- **編集を「家具」と「部屋」に分ける** — 家具を動かすときに壁のつまみが邪魔にならないよう、編集するものを切りかえられる
- **物を登録** — 家具をタップ → 引き出し・段を選ぶ → 写真と名前で登録。「使用中」「貸し出し中」の印もつけられる
- **検索** — 名前で探すと、その家具まで視点が動き、引き出しや戸が3Dで開いて光る
- **スマホとパソコンの両方に対応** — スマホは下から出るシート、パソコンは右側のパネル。スマホを横向きにするとパネルが右に移り、編集中はシートを細くたたんで3Dを広く見られる。ダークモードにも対応
- **バックアップ** — 写真ごとまとめて保存（ZIP）、CSVで書き出し、復元

| 家具のつまみで大きさを変える | 部屋のつまみで形を変える |
|---|---|
| ![タンスを選ぶと、まわりに丸いつまみが出る](docs/screenshots/pc-furniture-handles.jpg) | ![部屋の角と壁に丸いつまみが出る](docs/screenshots/pc-room-handles.jpg) |

## 使った技術

| 分野 | 内容 |
|---|---|
| 言語 | HTML / CSS / JavaScript（ES Modules）。ビルドの道具なしで、そのままブラウザで動く |
| 3D | [three.js](https://threejs.org/) r160 — 家具の形は数字のデータ（幅・高さ・段の並び）からプログラムで組み立てる |
| データ保存 | 本番は claude.ai の Artifact（公開ページ）のデータベースと画像置き場。デモ版はブラウザの localStorage |
| テスト | Node.js の標準テスト（単体テスト 483件）＋ Playwright による実ブラウザでの画面テスト（スマホ・パソコン） |
| 開発 | [Claude Code](https://claude.com/claude-code)（AIのコーディング支援）と一緒に開発 |

### 工夫したところ

- **家具を「データ」で表す** — 家具は「横幅120cm、3段で、上の段は引き出し2つ」のような数字の組み合わせ。だから新しい種類を足しやすく、引き出し1つ1つに物を結びつけられる
- **保存先の差し替え口を1か所に** — データの読み書きは `js/store.js` だけが担当。本番（claude.ai のデータベース）とデモ（localStorage）を同じコードで切りかえられる
- **スマホで触りやすく** — 指でのドラッグ・ピンチ、小さい画面でのシート操作、iPhone の画面の端（セーフエリア）に合わせた配置

## AIとの開発について

コードは AI（Claude Code）が書いています。私は、作りたいものと使い方を決め、
計画を確認して許可を出し、できあがった画面を実際に使って確かめ、直してほしい点を伝える役割です。
機能ごとに「計画 → 許可 → 実装 → 自動テスト → 自分で確認」の順で進め、
これまでに 12回の版（Version 1〜12）を公開してきました。デモには、本番のあとに試作した機能（部屋の形のつまみ、ドアと窓を動かす、家具のつまみなど）も入れています。

## フォルダの構成

```
app/
  index.html        アプリ本体（claude.ai の公開ページ用）
  demo.html         デモ版（サンプルの部屋つき。tools/build-demo.mjs で作る）
  css/              見た目
  js/
    main.js         画面の状態と操作
    scene.js        three.js での3D表示（家具の組み立て、引き出しを開く動き）
    model.js        部屋・家具・物のデータと計算（家具93種類の定義）
    store.js        データの保存（claude.ai のデータベース / localStorage）
    editor.js       編集モード（家具の移動・サイズ変更）
    roomshape.js    部屋の形（壁の押し出し・角を切る・天井）
    openings.js     ドアと窓
    backup.js, zip.js  バックアップと復元
  test/             単体テスト・画面テスト
docs/screenshots/   この README の画像
```

## 自分のパソコンで動かす

```bash
cd app
npm install          # three.js を取ってくる（テスト用）
npm test             # 単体テスト（483件）
node tools/build-demo.mjs   # demo.html を作り直す
```

`demo.html` はそのままブラウザで開けません（JavaScript のモジュールを読むため）。
`python -m http.server` などで `app/` を配信して開いてください。

---

### English summary

**3D storage** is a web app that turns your room into a 3D model so you can find where you put things.
Build the room (push walls out, cut corners, sloped ceilings, doors and windows you can drag) and its furniture from 93 presets, register items with a photo and name
in each drawer or shelf, then search by name: the camera flies to the furniture and the drawer opens in 3D.
Built with plain HTML/CSS/JavaScript and three.js r160, works on phones and desktops, tested with
483 unit tests plus Playwright browser tests. Developed together with Claude Code (AI pair programming).
