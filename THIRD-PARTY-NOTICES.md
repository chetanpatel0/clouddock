# Third-party notices

CloudDock 2.0.0 bundles or depends on the components below. Their licences apply to those
components. The CloudDock application code is licensed separately under Apache-2.0; see `LICENSE`
and `NOTICE`.

This inventory reflects the versions locked in `package-lock.json` for the 2.0.0 release. It is
included in the packaged application next to `CloudDock.exe`.

## Bundled at runtime

| Component | Version | Licence | Copyright / project |
| --- | --- | --- | --- |
| Electron | 33.4.11 | MIT | Copyright (c) Electron contributors; Copyright (c) 2013-2020 GitHub Inc. — https://www.electronjs.org |
| Chromium | shipped with Electron | BSD-style and other licences | Chromium contributors — https://www.chromium.org |
| Node.js | shipped with Electron | MIT | Node.js contributors — https://nodejs.org |
| rclone-extra | 1.76.0-extra | MIT | Derived from rclone, Copyright (C) 2012 Nick Craig-Wood and contributors — https://github.com/gulp79/rclone-extra |
| React | 18.3.1 | MIT | Copyright (c) Facebook, Inc. and its affiliates — https://react.dev |
| React DOM | 18.3.1 | MIT | Copyright (c) Facebook, Inc. and its affiliates — https://react.dev |
| Zustand | 5.1.0 | MIT | Copyright (c) 2019 Paul Henschel — https://zustand-demo.pmnd.rs |
| FlexSearch | 0.7.43 | Apache-2.0 | Thomas Wilkerling — https://github.com/nextapps-de/flexsearch |
| lucide-react / Lucide | 0.468.0 | ISC | Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022. — https://lucide.dev |

Electron's own licence files (`LICENSE.electron.txt`, `LICENSES.chromium.html`) are included next to
the executable by electron-builder. Those files contain the full Chromium/Node.js notice set.

## Build-time only

These tools are used to build or package CloudDock but are not part of the application runtime.
They are credited because their licences require notice when their output is distributed.

| Component | Version | Licence | Copyright / project |
| --- | --- | --- | --- |
| Vite | 5.4.21 | MIT | Copyright (c) 2019-present, VoidZero Inc. and Vite contributors — https://vite.dev |
| TypeScript | 5.9.3 | Apache-2.0 | Copyright (c) Microsoft Corporation — https://www.typescriptlang.org |
| electron-builder | 26.18.0 | MIT | Copyright (c) 2015 Loopline Systems; maintained by Vladimir Krivosheev — https://www.electron.build |
| @vitejs/plugin-react | 4.7.0 | MIT | Copyright (c) 2019-present, Yuxi (Evan) You and Vite contributors — https://github.com/vitejs/vite-plugin-react |
| cross-env | 7.0.3 | MIT | Copyright (c) 2017 Kent C. Dodds — https://github.com/kentcdodds/cross-env |
| vite-plugin-electron | 0.29.1 | MIT | Copyright (c) 2022 Leo Wang — https://github.com/electron-vite/vite-plugin-electron |
| NSIS (installer and portable launcher) | bundled with electron-builder | zlib/libpng-style | Copyright (C) 1999-2022 Contributors — https://nsis.sourceforge.io |

## rclone-extra licence

CloudDock ships **rclone-extra v1.76.0-extra**, a community build of rclone maintained at
<https://github.com/gulp79/rclone-extra>. rclone itself is:

> Copyright (C) 2012 by Nick Craig-Wood <http://www.craig-wood.com/nick/>

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial
portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

The rclone-extra build adds backends and patches on top of upstream rclone. Those additions remain
under the MIT licence of the project unless a backend's own directory states otherwise. Backend
plugins that wrap third-party services do not change those services' terms of use.

The full rclone licence text is included with the packaged app at
`resources\resources\bin\rclone-COPYING.txt`.

### Terabox backend

The Terabox backend originates from the community fork at
<https://github.com/x1arch/rclone/tree/backend/terabox> and is distributed as part of rclone-extra.
Terabox service terms and API behaviour are controlled by 1024terabox:
<https://www.1024terabox.com/integrations/docs?lang=en>. CloudDock only supplies configuration
fields and a cookie guide; it does not bypass Terabox authentication or limits.

## WinFsp

WinFsp is **not** bundled. It is an optional system driver the user installs separately to enable
cloud drive letters. WinFsp is distributed under GPLv3 with a special exception for open-source
software. See <https://winfsp.dev> for details and its licence.

## Icons and artwork

The CloudDock logo (`logo.png`), the generated application icon, and all CloudDock UI artwork are
original to this project or are rendered from Lucide icons under the ISC licence.

## Full MIT licence text

The following MIT terms apply to the MIT-licensed components listed above. Each component's
copyright notice is listed in its table row.

```text
MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Full ISC licence text

The following ISC terms apply to Lucide:

```text
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part
of Feather (MIT). All other copyright (c) for Lucide are held by Lucide
Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY
SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION
OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN
CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

## Apache-2.0 components

FlexSearch and TypeScript are Apache-2.0. The complete Apache License 2.0 text is in `LICENSE`,
which is distributed with CloudDock. The copyright holders are listed in the tables above.

## NSIS licence

NSIS is distributed under a zlib/libpng-style licence:

```text
Copyright (C) 1999-2022 Contributors

This software is provided 'as-is', without any express or implied warranty.
In no event will the authors be held liable for any damages arising from the
use of this software.

Permission is granted to anyone to use this software for any purpose,
including commercial applications, and to alter it and redistribute it
freely, subject to the following restrictions:

1. The origin of this software must not be misrepresented; you must not claim
   that you wrote the original software. If you use this software in a
   product, an acknowledgment in the product documentation would be
   appreciated but is not required.
2. Altered source versions must be plainly marked as such, and must not be
   misrepresented as being the original software.
3. This notice may not be removed or altered from any source distribution.
```

## Full licence references

- MIT: <https://opensource.org/license/mit>
- Apache-2.0: <https://www.apache.org/licenses/LICENSE-2.0>
- ISC: <https://opensource.org/license/isc>
- BSD-style Chromium notices: see `LICENSES.chromium.html` in the application folder
- WinFsp: <https://winfsp.dev>
