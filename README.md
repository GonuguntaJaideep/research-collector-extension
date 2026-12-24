# Research Collector

A Chrome extension for saving research without leaving the page you're reading. It was built for industrial design students, as part of a research workspace.

## What it does

- Press **Select**, then drag over text or click an image to save it.
- Saved items are listed in Chrome's side panel, each with the page it came from.
- **Send** puts them on a board in the workspace app.

**Send only works when the workspace app is running on the same computer** (`http://localhost:3000`). The app is not part of this repository. Collecting works without it.

## Install

1. Download this repository (**Code → Download ZIP**) and unzip it.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode**.
4. Press **Load unpacked** and choose the unzipped folder.

`test/test-page.html` is a simple page to try it on.

## Credits and licence

- Code: MIT, see [LICENSE](LICENSE).
- Font: [42dot Sans](https://github.com/42dot/42dot-Sans), Copyright 2024 The 42dot Sans Project Authors, [SIL Open Font License 1.1](https://openfontlicense.org).
- Icons: from [Tabler Icons](https://github.com/tabler/tabler-icons) and [Ant Design Icons](https://github.com/ant-design/ant-design-icons), both MIT.
