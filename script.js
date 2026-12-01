        // Состояние приложения и доступ к интерфейсу
        // ────────────────────────────────────────────────────────────
        const $ = id => document.getElementById(id);
        let player, busy = false, modelName = "model";

        // Настройка WebGL и прозрачности PMA
        // ────────────────────────────────────────────────────────────
        if (!window.spine) {
            $('status').textContent = 'Не найдена библиотека Spine/spine-player.js. Проверьте путь и локальный HTTP-сервер.';
            throw Error('Spine library missing');
        }
        const usePMA = () => $('alphaMode').value !== 'straight';
        const convertPMA = () => $('alphaMode').value === 'convert';
        const nearest = () => $('textureFilter').value === 'nearest';
        // Для Straight RGB используем отдельные коэффициенты накопления альфы.
        const originalUpload = spine.webgl.GLTexture.prototype.update;
        spine.webgl.GLTexture.prototype.update = function (m) {
            const gl = this.context.gl, old = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, convertPMA());
            try {
                return originalUpload.call(this, m);
            }
            finally {
                gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, old);
            }
        };
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (t, o) {
            if (['webgl', 'webgl2', 'experimental-webgl'].includes(t))
                o = { ...o, preserveDrawingBuffer: true, antialias: false };
            const context = original.call(this, t, o);
            if (context && ['webgl', 'webgl2', 'experimental-webgl'].includes(t) && !context.__alphaBlendPatched) {
                const blend = context.blendFunc.bind(context);
                context.blendFunc = (src, dst) => {
                    if (src === context.SRC_ALPHA && (dst === context.ONE_MINUS_SRC_ALPHA || dst === context.ONE))
                        context.blendFuncSeparate(src, dst, context.ONE, dst);
                    else blend(src, dst);
                };
                context.__alphaBlendPatched = true;
            }
            return context;
        };

        // Вспомогательные функции для бинарных файлов
        // ────────────────────────────────────────────────────────────
        const enc = new TextEncoder();
        const bytes = (...a) => Uint8Array.from(a);
        const join = (...a) => {
            let r = new Uint8Array(a.reduce((s, x) => s + x.length, 0)), i = 0;
            for (let x of a) {
                r.set(x, i);
                i += x.length;
            }
            return r;
        };
        const u32 = n => bytes(n >>> 24, n >>> 16, n >>> 8, n);
        function save(b, name) {
            let u = URL.createObjectURL(b), a = document.createElement('a');
            a.href = u;
            a.download = name;
            document.body.append(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(u), 60000);
        }

        // Canvas и фильтрация текстур
        // ────────────────────────────────────────────────────────────
        function canvas() {
            let c = player?.canvas || document.querySelector('#player canvas');
            if (!c || !c.width || !c.height)
                throw Error('Canvas недоступен');
            return c;
        }
        function textureMode() {
            const gl = player.context.gl;
            const textures = new Set();
            for (const skin of player.skeleton.data.skins)
                for (const e of skin.getAttachments()) {
                    const t = e.attachment.region?.texture;
                    if (t)
                        textures.add(t);
                }
            const old = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
            const filter = nearest() ? gl.NEAREST : gl.LINEAR;
            try {
                for (const t of textures) {
                    t.bind();
                    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, convertPMA());
                    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, t.getImage());
                    t.setFilters(filter, filter);
                }
                player.config.premultipliedAlpha = usePMA();
            } finally { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, old); }
        }

        // Границы модели и независимый рендерер
        // ────────────────────────────────────────────────────────────
        function bounds(sk) {
            const o = new spine.Vector2(), z = new spine.Vector2();
            sk.getBounds(o, z);
            if (!Number.isFinite(z.x + z.y) || z.x <= 0 || z.y <= 0)
                throw Error('Нет видимой геометрии');
            return { x: o.x, y: o.y, r: o.x + z.x, t: o.y + z.y };
        }
        // Исходный размер: одна единица координат скелета на пиксель.
        function exportDimensions(box, mode, video = false) {
            if (mode === 'custom') {
                const prefix = video ? 'video' : 'image';
                const w = $(prefix + 'Width').valueAsNumber, h = $(prefix + 'Height').valueAsNumber;
                const limit = video ? 4096 : 8192;
                if (![w,h].every(n => Number.isInteger(n) && n >= 1 && n <= limit)) throw Error(`Введите целые размеры от 1 до ${limit} px.`);
                if (video && $('videoFormat').value !== 'gif' && (w % 2 || h % 2)) throw Error('Для WebM и MP4 ширина и высота должны быть чётными.');
                return {w,h,native:false,custom:true};
            }
            if (mode !== 'original') return { w: +mode, h: +mode, native: false };
            const step = video && $('videoFormat').value !== 'gif' ? 2 : 1;
            const pixel = assetType==='pixel' && $('pixelMode').checked ? +$('pixelScale').value : 1;
            return {
                w: Math.max(step, Math.ceil((Math.ceil(box.r) - Math.floor(box.x)) * pixel / step) * step),
                h: Math.max(step, Math.ceil((Math.ceil(box.t) - Math.floor(box.y)) * pixel / step) * step),
                native: true, pixel
            };
        }
        function makeExport(sk, box, videoSize = null) {
            const gl = player.context.gl, renderer = player.sceneRenderer, cam = renderer.camera;
            const dims = videoSize || exportDimensions(box, $('size').value);
            const { w, h } = dims;
            const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS), 8192);
            if (Math.max(w, h) > limit) throw Error(`GPU не поддерживает ${w} × ${h}. Выберите меньшее разрешение.`);
            const requestedScale = Math.max(1, +$('ss').value);
            const scale = Math.max(w, h) * requestedScale <= limit ? requestedScale : 1;
            const bg = backgroundEnabled() && !dims.sheet ? backgroundImage : null;
            const pma = usePMA(), rawOutput = !videoSize && $('imageFormat').value === 'png' && $('alphaOutput').value === 'raw', opaque = !bg && !!videoSize && !dims.sheet && !$('videoAlpha').checked;
            const qw = w * scale, qh = h * scale;
            if (!videoSize && Math.max(qw, qh) >= 8192 && matchMedia('(pointer: coarse)').matches && !confirm('Рендер высокого разрешения требует много памяти. Продолжить?'))
                throw Error('Экспорт отменён');
            const fb = gl.createFramebuffer(), tex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, qw, qh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
            const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            if (!ok) {
                gl.deleteFramebuffer(fb);
                gl.deleteTexture(tex);
                throw Error('Не удалось создать буфер экспорта');
            }
            ;
            const raw = new Uint8Array(qw * qh * 4), hi = document.createElement('canvas'), out = document.createElement('canvas');
            hi.width = qw; hi.height = qh;
            out.width = w; out.height = h;
            const hc = hi.getContext('2d'), oc = out.getContext('2d'), im = hc.createImageData(qw, qh), span = Math.max(box.r - box.x, box.t - box.y) / 0.88;
            return { out, draw() {
                    const old = [cam.viewportWidth, cam.viewportHeight, cam.zoom, cam.position.x, cam.position.y], vp = gl.getParameter(gl.VIEWPORT);
                    try {
                        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
                        gl.viewport(0, 0, qw, qh);
                        gl.clearColor(0, 0, 0, 0);
                        gl.clear(gl.COLOR_BUFFER_BIT);
                        const fit = Math.max((box.r-box.x)/w, (box.t-box.y)/h) / 0.88;
                        cam.setViewport(dims.native ? w/(dims.pixel||1) : dims.custom ? w*fit : span, dims.native ? h/(dims.pixel||1) : dims.custom ? h*fit : span);
                        cam.zoom = 1;
                        cam.position.x = (box.x + box.r) / 2;
                        cam.position.y = (box.y + box.t) / 2;
                        renderer.begin();
                        renderer.drawSkeleton(sk, pma);
                        renderer.end();
                        gl.readPixels(0, 0, qw, qh, gl.RGBA, gl.UNSIGNED_BYTE, raw);
                    }
                    finally {
                        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
                        gl.viewport(...vp);
                        cam.setViewport(old[0], old[1]);
                        cam.zoom = old[2];
                        cam.position.x = old[3];
                        cam.position.y = old[4];
                        cam.update();
                    }
                    for (let y = 0; y < qh; y++)
                        for (let x = 0; x < qw; x++) {
                            let i = ((qh - 1 - y) * qw + x) * 4, j = (y * qw + x) * 4, a = raw[i + 3];
                            im.data[j + 3] = opaque ? 255 : a;
                            for (let k = 0; k < 3; k++)
                                im.data[j + k] = (opaque || rawOutput) ? raw[i + k] : (a ? Math.min(255, Math.round(raw[i + k] * 255 / a)) : 0);
                        }
                    hc.putImageData(im, 0, 0);
                    oc.clearRect(0, 0, w, h);
                    oc.imageSmoothingEnabled = scale > 1;
                    oc.imageSmoothingQuality = 'high';
                    if (bg) {
                        oc.fillStyle = '#000'; oc.fillRect(0,0,w,h);
                        const f = Math.max(w/bg.naturalWidth,h/bg.naturalHeight);
                        const bw=bg.naturalWidth*f,bh=bg.naturalHeight*f;
                        oc.imageSmoothingEnabled=true;
                        oc.drawImage(bg,(w-bw)/2,(h-bh)/2,bw,bh);
                        oc.imageSmoothingEnabled=scale>1;
                    }
                    oc.drawImage(hi, 0, 0, w, h);
                    return out;
                }, close() {
                    gl.deleteFramebuffer(fb);
                    gl.deleteTexture(tex);
                } };
        }

        // Получение текущего кадра
        // ────────────────────────────────────────────────────────────
        function snapshot() {
            textureMode();
            const sk = player.skeleton, r = makeExport(sk, bounds(sk));
            try {
                return r.draw();
            }
            finally {
                r.close();
            }
        }

        // Кодирование PNG: палитра и 16 бит на канал
        // ────────────────────────────────────────────────────────────
        const crcTable = Array.from({ length: 256 }, (_, i) => {
            for (let j = 0; j < 8; j++)
                i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1;
            return i;
        });
        function chunk(n, d) {
            let b = join(enc.encode(n), d), c = 0xffffffff;
            for (let x of b)
                c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
            return join(u32(d.length), b, u32(c ^ 0xffffffff));
        }
        async function indexed(c) {
            let w = c.width, h = c.height, p = c.getContext('2d').getImageData(0, 0, w, h).data;
            let hist = new Map(), key = (r, g, b, a) => a === 0 ? 0 : 1 + ((r >> 3) << 14) + ((g >> 3) << 9) + ((b >> 3) << 4) + (a >> 4);
            for (let i = 0; i < p.length; i += 4) {
                let k = key(...p.subarray(i, i + 4)), v = hist.get(k);
                if (!v)
                    hist.set(k, v = [0, 0, 0, 0, 0, k]);
                v[4]++;
                for (let j = 0; j < 4; j++)
                    v[j] += p[i + j];
            }
            let transparent = hist.get(0);
            hist.delete(0);
            let bins = [...hist.values()].map(v => [...v.slice(0, 4).map(x => x / v[4]), v[4], v[5]]);
            let boxes = bins.length ? [bins] : [];
            function stats(b) {
                let lo = [255, 255, 255, 255], hi = [0, 0, 0, 0], n = 0;
                for (let v of b) {
                    n += v[4];
                    for (let j = 0; j < 4; j++) {
                        lo[j] = Math.min(lo[j], v[j]);
                        hi[j] = Math.max(hi[j], v[j]);
                    }
                }
                let ranges = hi.map((x, j) => (x - lo[j]) * (j === 3 ? 1.5 : 1)), axis = ranges.indexOf(Math.max(...ranges));
                return [ranges[axis] * Math.sqrt(n), axis, n];
            }
            while (boxes.length < 256 - (transparent ? 1 : 0)) {
                let best = -1, score = -1, st;
                boxes.forEach((b, i) => {
                    if (b.length > 1) {
                        let s = stats(b);
                        if (s[0] > score) {
                            best = i;
                            score = s[0];
                            st = s;
                        }
                    }
                });
                if (best < 0)
                    break;
                let b = boxes[best].sort((a, z) => a[st[1]] - z[st[1]]), n = 0, k = 0;
                while (k < b.length - 1 && n < st[2] / 2)
                    n += b[k++][4];
                k = Math.max(1, k);
                boxes.splice(best, 1, b.slice(0, k), b.slice(k));
            }
            let palette = transparent ? [[0, 0, 0, 0]] : [], map = new Map();
            if (transparent)
                map.set(0, 0);
            for (let b of boxes) {
                let n = b.reduce((s, v) => s + v[4], 0), idx = palette.length;
                palette.push([0, 1, 2, 3].map(j => Math.round(b.reduce((s, v) => s + v[j] * v[4], 0) / n)));
                for (let v of b)
                    map.set(v[5], idx);
            }
            let raw = new Uint8Array((w + 1) * h);
            for (let y = 0; y < h; y++)
                for (let x = 0; x < w; x++) {
                    let i = (y * w + x) * 4;
                    raw[y * (w + 1) + x + 1] = map.get(key(...p.subarray(i, i + 4)));
                }
            let compressed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
            return new Blob([bytes(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', join(u32(w), u32(h), bytes(8, 3, 0, 0, 0))), chunk('PLTE', bytes(...palette.flatMap(v => v.slice(0, 3)))), chunk('tRNS', bytes(...palette.map(v => v[3]))), chunk('IDAT', compressed), chunk('IEND', bytes())], { type: 'image/png' });
        }
        async function rgba64(c) {
            const w = c.width, h = c.height, ctx = c.getContext('2d');
            let y = 0;
            const rows = new ReadableStream({ pull(controller) {
                    if (y === h) {
                        controller.close();
                        return;
                    }
                    const count = Math.min(8, h - y), p = ctx.getImageData(0, y, w, count).data, raw = new Uint8Array(count * (w * 8 + 1));
                    for (let r = 0; r < count; r++) {
                        let j = r * (w * 8 + 1) + 1;
                        for (let i = r * w * 4; i < (r + 1) * w * 4; i++) {
                            raw[j++] = p[i];
                            raw[j++] = p[i];
                        }
                    }
                    y += count;
                    controller.enqueue(raw);
                } });
            const reader = rows.pipeThrough(new CompressionStream('deflate')).getReader();
            const parts = [bytes(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', join(u32(w), u32(h), bytes(16, 6, 0, 0, 0)))];
            while (true) {
                const { done, value } = await reader.read();
                if (done)
                    break;
                parts.push(chunk('IDAT', value));
            }
            parts.push(chunk('IEND', bytes()));
            return new Blob(parts, { type: 'image/png' });
        }

        // Управление экспортом и обработка ошибок
        // ────────────────────────────────────────────────────────────
        async function run(fn) {
            if (busy)
                return;
            busy = true;
            refreshLibrary();
            for (const id of renderControls) $(id).disabled = true;
            $('loadModel').disabled = true;
            refreshLibrary();
            $('png').disabled = $('video').disabled = true;
            try {
                await fn();
            }
            catch (e) {
                $('progress').textContent = 'Ошибка: ' + e.message;
                console.error(e);
            }
            finally {
                busy = false;
                updateExportControls();
                $('loadModel').disabled = false;
                refreshLibrary();
            }
        }

        // Экспорт PNG
        // ────────────────────────────────────────────────────────────
        const canvasBlob = (c, type, quality) => new Promise((resolve, reject) => c.toBlob(b => b && b.type === type ? resolve(b) : reject(Error('Формат не поддерживается браузером: ' + type)), type, quality));
        $('png').onclick = () => run(async () => {
            let c = snapshot(), format = $('imageFormat').value, mode = $('pngMode').value;
            if (format === 'jpeg') {
                const flat = document.createElement('canvas'); flat.width = c.width; flat.height = c.height;
                const ctx = flat.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0,0,c.width,c.height); ctx.drawImage(c,0,0); c = flat;
            }
            const blob = format === 'png' && mode === 'indexed' ? await indexed(c) : format === 'png' && mode === 'rgba64' ? await rgba64(c) : await canvasBlob(c, 'image/' + format, Math.max(.01,Math.min(1,Number($('imageQuality').value)/100 || .95)));
            save(blob, modelName + '.' + (format === 'jpeg' ? 'jpg' : format));
            $('progress').textContent = `${format.toUpperCase()} готов: ${c.width} × ${c.height}`;
        });

        // Контейнер WebM (EBML)
        // ────────────────────────────────────────────────────────────
        function num(n) {
            let a = [];
            do {
                a.unshift(n % 256);
                n = Math.floor(n / 256);
            } while (n);
            return bytes(...a);
        }
        function vint(n) {
            let l = 1;
            while (n >= 2 ** (7 * l) - 1)
                l++;
            let a = new Uint8Array(l);
            for (let i = l - 1; i >= 0; i--) {
                a[i] = n % 256;
                n = Math.floor(n / 256);
            }
            a[0] |= 1 << (8 - l);
            return a;
        }
        const el = (id, d) => join(num(id), vint(d.length), d), N = (id, n) => el(id, num(n)), S = (id, s) => el(id, enc.encode(s));
        function F(id, n) {
            let a = new Uint8Array(8);
            new DataView(a.buffer).setFloat64(0, n);
            return el(id, a);
        }
        function webm(frames, w, h, duration, fps, codec, alphaFrames) {
            let header = el(0x1a45dfa3, join(N(0x4286, 1), N(0x42f7, 1), N(0x42f2, 4), N(0x42f3, 8), S(0x4282, 'webm'), N(0x4287, 2), N(0x4285, 2)));
            let info = el(0x1549a966, join(N(0x2ad7b1, 1000000), F(0x4489, duration * 1000), S(0x4d80, 'Alicia'), S(0x5741, 'Alicia')));
            let tracks = el(0x1654ae6b, el(0xae, join(N(0xd7,1), N(0x73c5,1), N(0x83,1), S(0x86,codec === 'vp8' ? 'V_VP8' : 'V_VP9'), N(0x23e383,Math.round(1e9/fps)), el(0xe0,join(N(0xb0,w),N(0xba,h), ...(alphaFrames ? [N(0x53c0,1)] : []))))));
            let clusters = [], blocks = [], base = 0;
            for (let f of frames) {
                let t = Math.round(f.t / 1000);
                if (t - base > 30000) {
                    clusters.push(el(0x1f43b675, join(N(0xe7, base), ...blocks)));
                    blocks = [];
                    base = t;
                }
                let dt = t - base;
                if (alphaFrames) {
                    const af = alphaFrames.get(f.t); if (!af) throw Error('Нет альфа-кадра');
                    const block = el(0xa1, join(bytes(0x81,dt >> 8,dt & 255,0),f.data));
                    const extra = el(0x75a1,el(0xa6,join(N(0xee,1),el(0xa5,af))));
                    blocks.push(el(0xa0,join(block,extra,...(f.key ? [] : [el(0xfb,bytes(0xff))]))));
                } else blocks.push(el(0xa3, join(bytes(0x81, dt >> 8, dt & 255, f.key ? 128 : 0), f.data)));
            }
            if (blocks.length)
                clusters.push(el(0x1f43b675, join(N(0xe7, base), ...blocks)));
            return new Blob([header, el(0x18538067, join(info, tracks, ...clusters))], { type: 'video/webm' });
        }

        // Покадровый экспорт видео и отмена
        // ────────────────────────────────────────────────────────────
        let cancelled = false;
        const pause = ms => new Promise(r => setTimeout(r, ms));
        $('cancel').onclick = () => {
            cancelled = true;
            $('cancel').disabled = true;
            $('progress').textContent = 'Отмена…';
        };
        async function recordMP4(r,pose,count,fps,mbps,check,name) {
            if (!window.MediaRecorder || !r.out.captureStream) throw Error('MediaRecorder недоступен');
            const mime = ['video/mp4;codecs=avc1.420034','video/mp4;codecs=avc1','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t));
            if (!mime) throw Error('MP4 не поддерживается этим браузером. Выберите WebM.');
            pose(0); r.draw();
            const stream=r.out.captureStream(fps), chunks=[];
            let rec;
            try {
                rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:mbps*1000000});
                const done=new Promise((resolve,reject)=>{rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};rec.onstop=resolve;rec.onerror=e=>reject(e.error);});
                done.catch(()=>{});
                rec.start();
                const start=performance.now();
                for(let i=0;i<count;i++){
                    check(); pose(i/fps);r.draw();
                    $('progress').textContent=`MP4 ${i+1}/${count}`;
                    await pause(Math.max(0,start+(i+1)*1000/fps-performance.now()));
                }
                rec.stop(); await done; check();
                if(!chunks.length) throw Error('Пустая запись MP4');
                save(new Blob(chunks,{type:'video/mp4'}),modelName+'_'+name.replace(/[^\w.-]/g,'_')+'.mp4');
                $('progress').textContent='MP4 готов';
            } finally {if(rec && rec.state!=='inactive')rec.stop();stream.getTracks().forEach(t=>t.stop());}
        }
        // GIF89a: локальный кодировщик, без внешних библиотек.
        async function recordGIF(r, pose, count, fps, check, name, transparent, duration) {
            const w=r.out.width,h=r.out.height, parts=[];
            const bytes=(...v)=>Uint8Array.from(v), word=v=>[v&255,v>>8&255];
            parts.push(new TextEncoder().encode('GIF89a'),bytes(...word(w),...word(h),0xf7,0,0));
            const palette=new Uint8Array(768);
            for(let i=0;i<256;i++){palette[i*3]=Math.round((i>>5)*255/7);palette[i*3+1]=Math.round((i>>2&7)*255/7);palette[i*3+2]=(i&3)*85;}
            parts.push(palette,bytes(0x21,0xff,11),new TextEncoder().encode('NETSCAPE2.0'),bytes(3,1,0,0,0));
            for(let i=0;i<count;i++){
                check(); pose(i/fps); const c=r.draw(), data=c.getContext('2d').getImageData(0,0,w,h).data;
                const delay=Math.max(1,Math.round(Math.min(duration,(i+1)/fps)*100)-Math.round(i/fps*100));
                parts.push(bytes(0x21,0xf9,4,transparent?9:4,...word(delay),0,0,0x2c,0,0,0,0,...word(w),...word(h),0,8));
                // Clear codes keep the code width at 9 bits; bounded memory per frame.
                const packed=new Uint8Array(Math.ceil((w*h+Math.ceil(w*h/200)+2)*9/8));
                let pos=0,acc=0,bits=0;
                function emit(v){acc|=v<<bits;bits+=9;while(bits>=8){packed[pos++]=acc&255;acc>>>=8;bits-=8;}}
                for(let j=0;j<w*h;j++){
                    if(j%200===0)emit(256);
                    const k=j*4; let idx=(Math.round(data[k]*7/255)<<5)|(Math.round(data[k+1]*7/255)<<2)|Math.round(data[k+2]*3/255);
                    if(transparent)idx=data[k+3]<128?0:Math.max(1,idx);
                    emit(idx);
                }
                emit(257);if(bits)packed[pos++]=acc&255;
                const blocks=new Uint8Array(pos+Math.ceil(pos/255)+1);let offset=0;
                for(let j=0;j<pos;j+=255){const n=Math.min(255,pos-j);blocks[offset++]=n;blocks.set(packed.subarray(j,j+n),offset);offset+=n;}
                parts.push(blocks);
                $('progress').textContent=`GIF ${i+1}/${count}`;await pause(0);
            }
            check();parts.push(bytes(0x3b));save(new Blob(parts,{type:'image/gif'}),modelName+'_'+name.replace(/[^\w.-]/g,'_')+'.gif');$('progress').textContent='GIF готов';
        }
        let clipAnimation=null;
        function syncClip(force=false){
            const anim=player?.animationState?.getCurrent(0)?.animation;
            if(force||anim!==clipAnimation){clipAnimation=anim;$('clipStart').value=0;$('clipEnd').value=anim?.duration||0;}
            const d=anim?.duration||0; $('clipStart').max=$('clipEnd').max=d;
            const a=$('clipStart').valueAsNumber,b=$('clipEnd').valueAsNumber;
            const valid=!!anim&&Number.isFinite(a)&&Number.isFinite(b)&&a>=0&&b<=d&&b>a;
            $('clipHint').textContent=valid?`Длительность: ${(b-a).toFixed(3)} сек. / ${d.toFixed(3)} сек.`:'Укажите корректный промежуток (начало меньше конца).';
            $('clipReset').disabled=busy||!anim;
            return valid;
        }
        $('clipReset').onclick=()=>{syncClip(true);updateExportControls();};
        for(const id of ['clipStart','clipEnd'])$(id).addEventListener('input',updateExportControls);
        setInterval(()=>{if(!busy&&player?.animationState?.getCurrent(0)?.animation!==clipAnimation)updateExportControls();},250);
        $('video').onclick = () => run(async () => {
            if (!['mp4','gif'].includes($('videoFormat').value) && (!window.VideoEncoder || !window.VideoFrame))
                throw Error('Этот браузер не поддерживает WebCodecs. Для видео нужен совместимый браузер и HTTPS или localhost. PNG доступен отдельно.');
            cancelled = false;
            $('cancel').disabled = false;
            let r, encoder, alphaEncoder, failure;
            const check = () => {
                if (cancelled)
                    throw Error('Экспорт отменён');
                if (failure)
                    throw failure;
            };
            try {
                textureMode();
                const entry = player.animationState.getCurrent(0), anim = entry.animation, sk = new spine.Skeleton(player.skeleton.data);
                if (player.skeleton.skin)
                    sk.setSkin(player.skeleton.skin);
                if(!syncClip()) throw Error('Некорректный промежуток');
                const start=$('clipStart').valueAsNumber, duration=$('clipEnd').valueAsNumber-start;
                const fps = +$('fps').value, count = Math.max(1, Math.ceil(duration * fps)), frames = [];
                let box;
                function pose(t) {
                    applyExportPose(sk, anim, start+t);
                }
                for (let i = 0; i < count; i++) {
                    check();
                    pose(i / fps);
                    let b = bounds(sk);
                    box = box ? { x: Math.min(box.x, b.x), y: Math.min(box.y, b.y), r: Math.max(box.r, b.r), t: Math.max(box.t, b.t) } : b;
                    if (i % 4 === 0) {
                        $('progress').textContent = `Подготовка ${i + 1}/${count}`;
                        await pause(20);
                    }
                }
                const dims = exportDimensions(box, $('videoSize').value, true);
                const { w, h } = dims;
                const format = $('videoFormat').value, transparent = $('videoAlpha').checked;
                const preset = $('bitratePreset').value;
                const mbps = Math.max(1,Math.min(100,preset === 'auto' ? Math.round(w*h*fps*.16/1e6) : Number(preset === 'custom' ? $('bitrate').value : preset) || 20));
                if (format === 'gif') {
                    if(w*h*count>100000000) throw Error('GIF слишком большой. Уменьшите разрешение, FPS или промежуток.');
                    r=makeExport(sk,box,dims); await recordGIF(r,pose,count,fps,check,anim.name,transparent,duration); return;
                }
                if (format === 'mp4') {
                    if (transparent) throw Error('MP4 не поддерживает прозрачность в этом экспортёре');
                    r = makeExport(sk,box,dims);
                    await recordMP4(r,pose,count,fps,mbps,check,anim.name);
                    return;
                }
                const alphaFrames = transparent ? new Map() : null;
                let config = { codec: format === 'vp8' ? 'vp8' : 'vp09.00.51.08', width: w, height: h, bitrate: mbps*1000000, bitrateMode: $('bitrateMode').value, framerate: fps, hardwareAcceleration: 'prefer-hardware', latencyMode: 'quality' };
                if (!(await VideoEncoder.isConfigSupported(config)).supported) {
                    config.hardwareAcceleration = 'no-preference';
                    if (!(await VideoEncoder.isConfigSupported(config)).supported)
                        throw Error('Кодек не поддерживает выбранное разрешение');
                }
                r = makeExport(sk, box, dims);
                encoder = new VideoEncoder({ output: f => {
                        let data = new Uint8Array(f.byteLength);
                        f.copyTo(data);
                        frames.push({ t: f.timestamp, key: f.type === 'key', data });
                    }, error: e => failure = e });
                encoder.configure(config);
                let ac, ax;
                if (transparent) {
                    ac = document.createElement('canvas'); ac.width=w; ac.height=h; ax=ac.getContext('2d');
                    alphaEncoder = new VideoEncoder({output:f=>{const data=new Uint8Array(f.byteLength);f.copyTo(data);alphaFrames.set(f.timestamp,data);},error:e=>failure=e});
                    alphaEncoder.configure({...config, hardwareAcceleration:'no-preference'});
                }
                for (let i = 0; i < count; i++) {
                    check();
                    await pause(80);
                    while (encoder.encodeQueueSize >= 2 || (alphaEncoder && alphaEncoder.encodeQueueSize >= 2)) {
                        check();
                        await pause(50);
                    }
                    check();
                    pose(i / fps);
                    let c = r.draw(), frame = new VideoFrame(c, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps), alpha: 'discard' });
                    try {
                        encoder.encode(frame, { keyFrame: transparent || i % (fps * 2) === 0 });
                        if (alphaEncoder) {
                            const im=c.getContext('2d').getImageData(0,0,w,h);
                            for(let j=0;j<im.data.length;j+=4){const a=im.data[j+3];im.data[j]=im.data[j+1]=im.data[j+2]=a;im.data[j+3]=255;}
                            ax.putImageData(im,0,0);
                            const af=new VideoFrame(ac,{timestamp:frame.timestamp,duration:frame.duration});
                            try {alphaEncoder.encode(af,{keyFrame:true});} finally {af.close();}
                        }
                    }
                    finally {
                        frame.close();
                    }
                    $('progress').textContent = `Экспорт ${i + 1}/${count} (${Math.round((i + 1) / count * 100)}%)`;
                    if (i % 8 === 7)
                        await encoder.flush();
                }
                await encoder.flush();
                if(alphaEncoder) await alphaEncoder.flush();
                check();
                frames.sort((a, b) => a.t - b.t);
                await pause(100);
                save(webm(frames, w, h, count / fps, fps, format, alphaFrames), modelName + '_' + anim.name.replace(/[\\/:*?"<>|]/g, '_') + '.webm');
                $('progress').textContent = 'Видео готово';
            }
            finally {
                $('cancel').disabled = true;
                if (encoder && encoder.state !== 'closed')
                    encoder.close();
                if (alphaEncoder && alphaEncoder.state !== 'closed') alphaEncoder.close();
                if (r)
                    r.close();
            }
        });

        // Загрузка локальных ресурсов и запуск Spine
        // ────────────────────────────────────────────────────────────
        // Чтение выбранных файлов без отправки на сервер.
        function dataURI(blob) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(blob);
            });
        }

        // Определение страниц атласа средствами самого Spine.
        function atlasPages(text) {
            const pages = [];
            new spine.TextureAtlas(text, name => {
                pages.push(name);
                const image = document.createElement('img');
                image.width = image.height = 16;
                return new spine.FakeTexture(image);
            });
            return pages;
        }

        function textureKey(name) {
            return name.split(/[\\/]/).pop().toLowerCase()
                .replace(/\.(png|webp|jpg|jpeg)$/i, '')
                .replace(/\.rgba4444$/i, '');
        }

        function releasePlayer() {
            backgroundImage = null;
            syncBackgroundPreview();
            if (!player) return;
            player.stopRendering?.();
            player.assetManager?.dispose();
            player.sceneRenderer?.dispose();
            player.context?.gl?.getExtension('WEBGL_lose_context')?.loseContext();
            player = null;
            $('player').replaceChildren();
        }

        // V19: управление несколькими скелетами и слоями.
        let assetType = 'unknown';
        let lastRenderAssets = null;
        function applyAssetRenderDefaults(type, files, atlas, textures) {
            const assets = [atlas, ...files, ...textures];
            const same = lastRenderAssets && lastRenderAssets.type === type &&
                assets.length === lastRenderAssets.assets.length &&
                assets.every((file, i) => file === lastRenderAssets.assets[i]);
            if (!same) {
                if (type === 'pixel') {
                    $('ss').value = '1';
                    $('textureFilter').value = 'nearest';
                } else if (lastRenderAssets?.type === 'pixel') {
                    $('ss').value = '2';
                    $('textureFilter').value = 'auto';
                }
            }
            lastRenderAssets = {type, assets};
        }
        let preferred = '', overrides = new Map(), queue = [], observedAnimation = null;
        // Тип определяется по именам GT и структуре скелета, не по Nearest.
        function classifyAsset(skeletonName, atlasName, data, atlasText) {
            if ([skeletonName, atlasName].some(n => /(?:^|[_-])illust(?:[_-]|\.)/i.test(n))) return 'illustration';
            const directional = /_(front|back|side)(?:\.|$)/i.test(skeletonName);
            const names = data.animations.map(a => a.name);
            const directionalAnimations = names.some(n => /_(front|back|side)$/i.test(n));
            const smallAtlas = [...atlasText.matchAll(/^size:\s*(\d+)\s*,\s*(\d+)/gm)];
            const small = smallAtlas.length > 0 && smallAtlas.every(m => +m[1] <= 512 && +m[2] <= 512);
            return (directional && directionalAnimations) || (small && directionalAnimations) ? 'pixel' : 'unknown';
        }
        function updateAdvancedControls() {
            const pixel = !!player && assetType === 'pixel';
            $('assetTypeStatus').textContent = 'Тип ресурсов: ' + (!player ? 'модель не загружена' : assetType === 'pixel' ? 'Pixel Assets' : assetType === 'illustration' ? 'иллюстрация' : 'не определён (расширенные функции заблокированы)');
            for (const id of ['directionPanel','tracksPanel','pixelPanel','skinPanel','eventsPanel']) {
                const dev = id === 'skinPanel' || id === 'eventsPanel';
                const panel = $(id), locked = dev || !pixel;
                panel.disabled = busy || locked;
                panel.classList.toggle('feature-locked', locked);
                panel.querySelector('.feature-status').textContent = dev ? 'В разработке - временно недоступно' : locked ? 'Доступно только для Pixel Assets' : 'Доступно для Pixel Assets';
            }
        }
        const options = (id, values, empty = null) => {
            const el=$(id), old=el.value; el.replaceChildren();
            if(empty!==null) el.add(new Option(empty,''));
            for(const v of values) el.add(new Option(typeof v==='string'?v:v.label,typeof v==='string'?v:v.value));
            if(Array.from(el.options).some(o=>o.value===old)) el.value=old;
        };
        const baseName = n => n.replace(/_(front|back|side)$/i,'');
        function preferredAnimation(data,fallback){return data.animations.find(a=>a.name===preferred)?.name || data.animations.find(a=>baseName(a.name)===baseName(preferred))?.name || fallback;}
        const pool = { skeletons: new Map(), atlases: new Map(), textures: new Map() };
        let groups = [], activeGroup = null;
        let backgroundImage = null;
        const backgroundEnabled = () => !!backgroundImage && $('assetBackground').checked;
        function backgroundFile(g) {
            const stem = assetStem(g.atlas.name).replace(/^illust_/, '');
            const matches = [...pool.textures.values()].filter(f => textureKey(cleanName(f.name)) === 'bg_'+stem && !g.textures.includes(f));
            return matches.length === 1 ? matches[0] : null;
        }
        async function loadBackground(g) {
            const file = backgroundFile(g);
            backgroundImage = null;
            if (!file) return;
            try {
                const img = new Image(); img.src = await dataURI(file); await img.decode(); backgroundImage = img;
                $('assetBackgroundName').textContent = file.name;
            } catch(e) { console.warn('Не удалось прочитать фон', e); }
        }
        // V20.6: фон рисуется GPU в мировых координатах, без CSS и PNG на каждом кадре.
        function syncBackgroundPreview() {
            const enabled = backgroundEnabled();
            $('assetBackgroundState').textContent = enabled ? 'Использовать фон' : 'Без фона';
            const p = player;
            if (!p?.sceneRenderer) return;
            if (!enabled) {
                p._previewBg?.texture.dispose();
                p._previewBg = null;
                return;
            }
            if (p._previewBg?.source !== backgroundImage) {
                p._previewBg?.texture.dispose();
                p._previewBg = null;
                try {
                    const c = document.createElement('canvas');
                    const limit = Math.min(2048, p.context.gl.getParameter(p.context.gl.MAX_TEXTURE_SIZE));
                    const scale = Math.min(1, limit / Math.max(backgroundImage.naturalWidth, backgroundImage.naturalHeight));
                    c.width = Math.max(1, Math.round(backgroundImage.naturalWidth * scale));
                    c.height = Math.max(1, Math.round(backgroundImage.naturalHeight * scale));
                    const ctx = c.getContext('2d');
                    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
                    ctx.drawImage(backgroundImage, 0, 0, c.width, c.height);
                    p._previewBg = {source: backgroundImage, texture: new spine.webgl.GLTexture(p.context, c), ratio: backgroundImage.naturalWidth / backgroundImage.naturalHeight};
                } catch (e) { console.error('Фон предпросмотра:', e); return; }
            }
            if (p._backgroundPreviewHook) return;
            const renderer = p.sceneRenderer, draw = p.drawFrame, drawSkeleton = renderer.drawSkeleton;
            let live = false;
            p.drawFrame = function(...args) {
                live = true;
                try { return draw.apply(this, args); } finally { live = false; }
            };
            renderer.drawSkeleton = function(...args) {
                const bg = p._previewBg;
                if (live && p === player && bg && backgroundEnabled() && args[0] === p.skeleton) {
                    try {
                        const key = [$('size').value, $('imageWidth').value, $('imageHeight').value, $('pixelMode').checked, $('pixelScale').value, $('mirror').checked, $('emotion').value, $('layer2').value, $('layerWeight').value, p.animationState.getCurrent(0)?.animation.name].join('|');
                        if (bg.key !== key) {
                            const box = bounds(p.skeleton), dims = exportDimensions(box, $('size').value);
                            const fit = Math.max((box.r-box.x)/dims.w, (box.t-box.y)/dims.h)/0.88;
                            const span = Math.max(box.r-box.x, box.t-box.y)/0.88;
                            const w = dims.native ? dims.w/(dims.pixel||1) : dims.custom ? dims.w*fit : span;
                            const h = dims.native ? dims.h/(dims.pixel||1) : dims.custom ? dims.h*fit : span;
                            const u = Math.min(1, (w/h)/bg.ratio), v = Math.min(1, bg.ratio/(w/h));
                            bg.rect = [(box.x+box.r-w)/2, (box.y+box.t-h)/2, w, h, (1-u)/2, (1+v)/2, (1+u)/2, (1-v)/2];
                            bg.key = key;
                        }
                        if (bg.rect) {
                            const gl = p.context.gl;
                            renderer.batcher.setBlendMode(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
                            renderer.drawTextureUV(bg.texture, ...bg.rect);
                        }
                    } catch (e) { if (!bg.warned) { console.warn('Фон предпросмотра:', e); bg.warned = true; } }
                }
                return drawSkeleton.apply(this, args);
            };
            p._backgroundPreviewHook = true;
        }
        $('assetBackground').onchange = () => updateExportControls();
        const cleanName = n => n.split(/[\\/]/).pop().toLowerCase().replace(/\(\d+\)(?=\.)/g,'');
        const assetStem = n => cleanName(n).replace(/\.atlas(?:\.txt)?$|\.skel(?:\.bytes)?$|\.bytes$|\.json$/i,'').replace(/_(front|back|side)$/i,'');
        const fileKey = f => [f.name,f.size,f.lastModified].join('|');
        function refreshLibrary(){
            options('assetLibrary',groups.map((g,i)=>({label:g.atlas.name+' ('+g.files.length+' скел.)',value:String(i)})));
            if(activeGroup && groups.includes(activeGroup)) $('assetLibrary').value=String(groups.indexOf(activeGroup));
            $('assetLibrary').disabled=busy||!groups.length;
            $('clearLibrary').disabled=busy||!Object.values(pool).some(m=>m.size);
        }
        $('assetLibrary').onchange=()=>{if(busy)return;const g=groups[+$('assetLibrary').value];if(!g)return;preferred='';activateGroup(g);};
        $('direction').onchange=()=>{if(assetType!=='pixel'||busy)return;preferred=player?.animationState.getCurrent(0)?.animation.name||'';loadActive();};
        $('clearLibrary').onclick=()=>{if(busy)return;releasePlayer();for(const m of Object.values(pool))m.clear();groups=[];activeGroup=null;lastRenderAssets=null;assetType='unknown';for(const id of ['skeletonFile','atlasFile','textureFiles'])$(id).value='';options('direction',[]);$('libraryStatus').textContent='Библиотека очищена';refreshLibrary();updateExportControls();};
        function activateGroup(g){if(activeGroup!==g){$('assetBackground').checked=false; backgroundImage=null; syncBackgroundPreview();}activeGroup=g;options('direction',g.files.map((f,i)=>({label:f.name,value:String(i)})));$('direction').value='0';refreshLibrary();loadActive();}
        // Прогресс загрузки: реальные счётчики этапов, без искусственных процентов.
        async function loadingStep(title, detail='', done=null, total=null){
            $('assetLoading').hidden=false;
            $('assetLoadingTitle').textContent=title;
            $('assetLoadingDetail').textContent=detail;
            const bar=$('assetLoadingBar');
            if(total>0 && done!==null){bar.max=total;bar.value=done;$('assetLoadingCount').textContent=done+' / '+total;}
            else {bar.removeAttribute('value');$('assetLoadingCount').textContent='';}
            // Даём браузеру отрисовать состояние до синхронного разбора Spine.
            await new Promise(resolve=>setTimeout(resolve, 32));
        }
        function finishLoading(){ $('assetLoading').hidden=true; }
        async function rebuildLibrary(){
            const candidates=[], warnings=[];
            let atlasDone=0, skeletonDone=0;
            await loadingStep("Проверка атласов", "Поиск страниц текстур", 0, pool.atlases.size);
            for(const atlas of pool.atlases.values()){
                await loadingStep("Проверка атласов", atlas.name, atlasDone, pool.atlases.size);
                try{
                    const text=(await atlas.text()).replace(/^\uFEFF/,'');const pages=atlasPages(text);if(!pages.length)throw Error('нет страниц');
                    const textures=pages.map(page=>{const matches=[...pool.textures.values()].filter(f=>textureKey(cleanName(f.name))===textureKey(cleanName(page)));if(matches.length!==1)throw Error('неоднозначная или отсутствующая текстура: '+page);return matches[0];});
                    candidates.push({atlas,text,textures,files:[]});
                }catch(e){warnings.push(atlas.name+': '+e.message);}
                atlasDone++;
            }
            for(const sk of pool.skeletons.values()){
                await loadingStep("Сопоставление скелетов", sk.name, skeletonDone, pool.skeletons.size);
                const named=candidates.filter(g=>assetStem(g.atlas.name)===assetStem(sk.name));
                const matches=[];
                for(const g of (named.length?named:candidates)){
                    await loadingStep("Сопоставление скелетов", sk.name+" / "+g.atlas.name, skeletonDone, pool.skeletons.size);
                    let probe;
                    try{probe=new spine.TextureAtlas(g.text,()=>new spine.FakeTexture({width:2048,height:2048}));const loader=new spine.AtlasAttachmentLoader(probe);if(/\.json$/i.test(sk.name))new spine.SkeletonJson(loader).readSkeletonData(await sk.text());else new spine.SkeletonBinary(loader).readSkeletonData(new Uint8Array(await sk.arrayBuffer()));matches.push(g);}catch(e){}finally{probe?.dispose();}
                }
                if(matches.length===1)matches[0].files.push(sk);else warnings.push(sk.name+': '+(matches.length?'несколько совместимых атласов':'нет совместимого атласа'));
                skeletonDone++;
            }
            await loadingStep("Формирование библиотеки", "Подготовка списка ассетов", skeletonDone, pool.skeletons.size);
            groups=candidates.filter(g=>g.files.length).map(g=>{const old=groups.find(o=>o.atlas===g.atlas&&o.files.length===g.files.length&&o.files.every((f,i)=>f===g.files[i])&&o.textures.every((f,i)=>f===g.textures[i]));return old||g;});
            $('libraryStatus').textContent='Наборов: '+groups.length+'; скелетов: '+pool.skeletons.size+(warnings.length?' | '+warnings.join(' | '):'');
        }
        function category(n){return /^\[emo\]/i.test(n)?'Эмоции':/^\[(sub|down)\]/i.test(n)?'Слои':/^(idle|walk|run|jump|attack|die|damaged)(_|$)/i.test(n)?'Основные':'Другие';}
        function browse(){if(!player)return; const q=$('animSearch').value.toLowerCase(), c=$('animCategory').value; options('animBrowser',player.skeleton.data.animations.map(a=>a.name).filter(n=>n.toLowerCase().includes(q)&&(!c||category(n)===c)));}
        $('animSearch').oninput=browse; $('animCategory').onchange=browse;
        function applyOverrides(sk){if(assetType!=='pixel')return; sk.scaleX=$('mirror').checked?-1:1; for(const [slot,name] of overrides){try{sk.setAttachment(slot,name);}catch(e){}}}
        function layers(){if(!player||assetType!=='pixel')return; for(const [i,id] of [[1,'emotion'],[2,'layer2']]){const n=$(id).value;const current=player.animationState.getCurrent(i);if(n){const e=current?.animation.name===n?current:player.animationState.setAnimation(i,n,true);e.alpha=i===2?+$('layerWeight').value:1;}else player.animationState.clearTrack(i);} }
        function applyExportPose(sk,anim,t){sk.setToSetupPose();anim.apply(sk,-1,t,false,null,1,spine.MixBlend.setup,spine.MixDirection.mixIn);for(const [id,weight] of [['emotion',1],['layer2',+$('layerWeight').value]]){const a=sk.data.findAnimation($(id).value);if(a&&assetType==='pixel')a.apply(sk,-1,t,true,null,weight,spine.MixBlend.replace,spine.MixDirection.mixIn);}applyOverrides(sk);sk.updateWorldTransform();}
        function showEvents(){return; /* В разработке */ const a=player?.animationState.getCurrent(0)?.animation; const root=$('eventList');root.replaceChildren();if(!a)return;const events=a.timelines.filter(t=>t instanceof spine.EventTimeline).flatMap(t=>t.events).sort((a,b)=>a.time-b.time);if(!events.length)root.textContent='Нет событий в основной анимации.';for(const e of events){const b=document.createElement('button');b.textContent=e.time.toFixed(3)+' с: '+e.data.name;b.onclick=()=>{if(busy)return;player.paused=true;player.playTime=e.time;player.animationState.getCurrent(0).trackTime=e.time;player.animationState.apply(player.skeleton);};root.append(b);}}
        function attachments(){if(!player)return;const sk=player.skeleton, slot=sk.findSlot($('slotChoice').value);if(!slot)return;const names=new Set();for(const skin of [sk.data.defaultSkin,sk.skin])if(skin){const a=[];skin.getAttachmentsForSlot(slot.data.index,a);for(const e of a)names.add(e.name);}options('attachmentChoice',[{label:'Скрыть',value:'__hide__'},...names]);}
        $('slotChoice').onchange=null; // В разработке
        $('skinChoice').onchange=null; // В разработке
        $('applyAttachment').onclick=null; // В разработке
        $('resetAttachments').onclick=null; // В разработке
        $('mirror').onchange=()=>{if(player)applyOverrides(player.skeleton);};
        for(const id of ['emotion','layer2','layerWeight'])$(id).onchange=layers;
        $('playSelected').onclick=()=>{if(player&&$('animBrowser').value){player.setAnimation($('animBrowser').value);player.config.animation=$('animBrowser').value;layers();}};
        function showQueue(){const el=$('queueList');el.replaceChildren();for(const n of queue){const li=document.createElement('li');li.textContent=n;el.append(li);}}
        $('queueAdd').onclick=null; // В разработке
        $('queueClear').onclick=null; // В разработке
        $('queuePlay').onclick=null; // В разработке
        function setupAdvanced(){const sk=player.skeleton;overrides.clear();queue=[];showQueue();observedAnimation=null;const names=sk.data.animations.map(a=>a.name);options('emotion',names.filter(n=>/^\[emo\]/i.test(n)),'Нет');options('layer2',names,'Нет');$('emotion').value=$('layer2').value='';options('skinChoice',sk.data.skins.map(s=>s.name));if(sk.skin)$('skinChoice').value=sk.skin.name;options('slotChoice',sk.slots.map(s=>s.data.name));attachments();browse();applyOverrides(sk);const state=player.animationState, original=state.apply;state.apply=function(s){const result=original.call(this,s);applyOverrides(s);return result;};showEvents();}
        setInterval(()=>{if(!player||busy)return;const a=player.animationState.getCurrent(0)?.animation;if(a!==observedAnimation){observedAnimation=a;layers();showEvents();}},150);
        $('pixelMode').onchange=()=>{if(assetType!=='pixel'||busy)return;if($('pixelMode').checked){$('ss').value='1';$('textureFilter').value='nearest';} $('player').classList.toggle('pixel-art',$('pixelMode').checked);if(player)textureMode();};
        $('sheetExport').onclick=()=>run(async()=>{if(assetType!=='pixel')throw Error('Только для Pixel Assets');if(!syncClip())throw Error('Выберите промежуток');textureMode();const anim=player.animationState.getCurrent(0).animation, sk=new spine.Skeleton(player.skeleton.data);if(player.skeleton.skin)sk.setSkin(player.skeleton.skin);const fps=$('sheetFPS').valueAsNumber,cols=$('sheetCols').valueAsNumber,start=$('clipStart').valueAsNumber,duration=$('clipEnd').valueAsNumber-start;if(!Number.isInteger(fps)||fps<1||fps>60||!Number.isInteger(cols)||cols<1||cols>64)throw Error('Проверьте FPS и столбцы');const count=Math.ceil(duration*fps);if(count>1000)throw Error('Слишком много кадров');let box;for(let i=0;i<count;i++){applyExportPose(sk,anim,start+i/fps);const b=bounds(sk);box=box?{x:Math.min(box.x,b.x),y:Math.min(box.y,b.y),r:Math.max(box.r,b.r),t:Math.max(box.t,b.t)}:b;}const dims={...exportDimensions(box,'original'),sheet:true};const columns=Math.min(cols,count),rows=Math.ceil(count/columns),c=document.createElement('canvas');c.width=columns*dims.w;c.height=rows*dims.h;if(c.width>8192||c.height>8192||c.width*c.height>32000000)throw Error('Таблица слишком большая');const ctx=c.getContext('2d'),r=makeExport(sk,box,dims);try{for(let i=0;i<count;i++){applyExportPose(sk,anim,start+i/fps);ctx.drawImage(r.draw(),i%columns*dims.w,Math.floor(i/columns)*dims.h);if(i%8===0){$('progress').textContent=`Sprite Sheet ${i+1}/${count}`;await pause(0);}}save(await canvasBlob(c,'image/png'),modelName+'_sheet.png');$('progress').textContent='Sprite Sheet готов';}finally{r.close();}});
        const renderControls = ['assetBackground','direction','mirror','animSearch','animCategory','animBrowser','playSelected','emotion','layer2','layerWeight','skinChoice','slotChoice','attachmentChoice','applyAttachment','resetAttachments','queueAdd','queuePlay','queueClear','pixelMode','pixelScale','sheetFPS','sheetCols','sheetExport','ss','alphaMode','textureFilter','alphaOutput','imageFormat','imageQuality','pngMode','size','videoFormat','videoSize','fps','bitrateMode','bitratePreset','bitrate','videoAlpha','clipStart','clipEnd','clipReset','imageWidth','imageHeight','videoWidth','videoHeight'];
        // Доступность параметров зависит от формата и возможностей браузера.
        const probeCanvas = document.createElement('canvas');
        probeCanvas.width = probeCanvas.height = 2;
        const imageSupport = Object.fromEntries(['png','webp','jpeg'].map(f => [f,
            probeCanvas.toDataURL('image/' + f).startsWith('data:image/' + f + ';')]));
        const mp4Support = !!window.MediaRecorder && !!probeCanvas.captureStream &&
            ['video/mp4;codecs=avc1.420034','video/mp4;codecs=avc1','video/mp4'].some(t => MediaRecorder.isTypeSupported(t));
        const webCodecs = !!window.VideoEncoder && !!window.VideoFrame;
        const videoSupport = {vp8: webCodecs, vp9: webCodecs, mp4: mp4Support, gif: true};
        function updateExportControls() {
            for (const id of renderControls) $(id).disabled = busy;
            for (const [mode,prefix] of [['size','image'],['videoSize','video']]) {
                const custom = $(mode).value === 'custom';
                $(prefix+'CustomSize').hidden = !custom;
                for (const axis of ['Width','Height']) $(prefix+axis).disabled = busy || !custom;
            }
            $('assetBackgroundLabel').hidden = !player || !backgroundImage;
            $('assetBackground').disabled = busy || !player || !backgroundImage;
            if (!backgroundImage) $('assetBackground').checked=false;
            syncBackgroundPreview();
            const bg = backgroundEnabled();
            if(bg){$('videoAlpha').checked=false; $('alphaOutput').value='straight';}
            const png = $('imageFormat').value === 'png';
            const mp4 = $('videoFormat').value === 'mp4', gif = $('videoFormat').value === 'gif';
            const restrict = (id, allowed, reason) => {
                const control = $(id), label = control.closest('label');
                control.disabled = busy || !allowed;
                label.classList.toggle('unsupported', !allowed);
                let note = label.querySelector('.restriction');
                if (!note) { note = document.createElement('small'); note.className = 'restriction'; label.append(note); }
                note.textContent = allowed ? '' : reason;
                note.hidden = allowed;
            };
            restrict('pngMode', png, 'Только PNG');
            restrict('alphaOutput', png && !bg, bg?'Недоступно при включённом фоне':'Только PNG');
            restrict('imageQuality', !png, 'PNG сохраняется без потерь');
            restrict('bitrateMode', !mp4 && !gif, gif?'GIF: битрейт не применяется':'MP4: режим выбирает браузер');
            restrict('bitratePreset', !gif, 'GIF: битрейт не применяется');
            restrict('videoAlpha', !mp4 && !bg, bg?'Фон включён':'MP4: прозрачность недоступна');
            if (mp4) $('videoAlpha').checked = false;
            restrict('bitrate', !gif && $('bitratePreset').value === 'custom', 'Выберите битрейт «Вручную»');
            for (const o of $('pngMode').options) {
                o.disabled = o.value !== 'full' && !window.CompressionStream;
            }
            if ($('pngMode').selectedOptions[0].disabled) $('pngMode').value = 'full';
            for (const [id, support] of [['imageFormat',imageSupport],['videoFormat',videoSupport]]) {
                for (const o of $(id).options) {
                    o.disabled = !support[o.value];
                    o.dataset.originalLabel ||= o.textContent;
                    o.textContent = o.dataset.originalLabel + (o.disabled ? ' - недоступно' : '');
                }
                if ($(id).selectedOptions[0]?.disabled) {
                    const available = Array.from($(id).options).find(o => !o.disabled);
                    if (available) { $(id).value = available.value; updateExportControls(); return; }
                }
            }
            $('imageHint').textContent = (png ? 'PNG: прозрачность, сжатие без потерь.' : $('imageFormat').value === 'jpeg' ? 'JPEG: белый фон, сжатие с потерями.' : 'WebP: прозрачность, регулируемое сжатие.') + (!window.CompressionStream && png ? ' 8/64 бит недоступны в этом браузере.' : '');
            $('videoHint').textContent = !videoSupport[$('videoFormat').value] ? 'Видеокодирование недоступно в этом браузере.' : gif ? 'GIF: до 256 цветов, бинарная прозрачность, бесконечный цикл.' : mp4 ? 'MP4: запись в реальном времени, без прозрачности.' : 'WebM: прозрачность экспериментальная. Кодек и размер проверяются перед экспортом.';
            $('png').disabled = busy || !player || !imageSupport[$('imageFormat').value];
            for (const el of $('advanced').querySelectorAll('input,select,button')) el.disabled = busy || !player;
            updateAdvancedControls();
            const validClip=syncClip();
            $('clipStart').disabled=$('clipEnd').disabled=busy||!clipAnimation;
            $('video').disabled = busy || !validClip || !videoSupport[$('videoFormat').value];
        }
        for (const id of ['imageFormat','videoFormat','bitratePreset','size','videoSize']) $(id).addEventListener('change', updateExportControls);
        updateExportControls();
        for (const id of ['ss','alphaMode','textureFilter']) $(id).addEventListener('change', () => {
            if (player && !busy) {
                try { textureMode(); } catch (e) { $('progress').textContent = e.message; }
            }
        });
        $('loadModel').onclick = async () => {
            if(busy)return;
            busy=true; $('loadModel').disabled=true; refreshLibrary(); updateExportControls();
            try{
                await loadingStep('Добавление файлов', 'Подготовка ресурсов');
                for(const [id,key] of [['skeletonFile','skeletons'],['atlasFile','atlases'],['textureFiles','textures']]){
                    for(const f of $(id).files)pool[key].set(fileKey(f),f);
                    $(id).value='';
                }
                await rebuildLibrary();
            }catch(e){$('libraryStatus').textContent='Ошибка: '+e.message;}
            finally{busy=false;finishLoading();$('loadModel').disabled=false;refreshLibrary();updateExportControls();}
            if(groups.length && !groups.includes(activeGroup)){preferred='';activateGroup(groups.find(g=>g.atlas===activeGroup?.atlas)||groups[0]);}
        };
        async function loadActive() {
            if (busy || !activeGroup) return;
            const status = $('status');
            const {files,atlas,textures}=activeGroup;
            const skeleton=files[Number($('direction').value)||0]||files[0];
            if (!skeleton || !atlas || !textures.length) {
                status.textContent = 'Выберите скелет, атлас и текстуры.';
                return;
            }
            busy = true;
            refreshLibrary();
            for (const id of renderControls) $(id).disabled = true;
            $('loadModel').disabled = $('png').disabled = $('video').disabled = true;
            try {
                status.textContent = 'Загрузка модели…';
                await loadingStep('Загрузка модели', skeleton.name);
                const atlasText = (await atlas.text()).replace(/^\uFEFF/, '');
                const pages = atlasPages(atlasText);
                if (!pages.length) throw Error('Атлас не содержит страниц.');
                const raw = {};
                const used = new Set();
                for (const page of pages) {
                    await loadingStep("Чтение текстур", page, used.size, pages.length);
                    const matches = textures.filter(file => textureKey(cleanName(file.name)) === textureKey(cleanName(page)));
                    const file = matches.length === 1 ? matches[0] :
                        pages.length === 1 && textures.length === 1 ? textures[0] : null;
                    if (!file || used.has(file)) throw Error('Не найдена однозначная текстура для страницы: ' + page);
                    used.add(file);
                    raw[page] = await dataURI(file);
                }
                await loadingStep("Разбор скелета и анимаций", skeleton.name);
                const isJSON = /\.json$/i.test(skeleton.name);
                const skeletonKey = isJSON ? 'model.json' : 'model.skel';
                // Читаем имена анимаций до запуска просмотрщика.
                const probeAtlas = new spine.TextureAtlas(atlasText, () =>
                    new spine.FakeTexture({width: 2048, height: 2048}));
                const loader = new spine.AtlasAttachmentLoader(probeAtlas);
                const data = isJSON
                    ? new spine.SkeletonJson(loader).readSkeletonData(await skeleton.text())
                    : new spine.SkeletonBinary(loader).readSkeletonData(new Uint8Array(await skeleton.arrayBuffer()));
                const initialAnimation = data.animations.find(a => a.name.toLowerCase() === 'idle')?.name
                    || data.animations.find(a => /^idle(?:_|$)/i.test(a.name))?.name || data.animations[0]?.name;
                probeAtlas.dispose();
                raw[skeletonKey] = await dataURI(skeleton);
                raw['model.atlas'] = await dataURI(new Blob([atlasText], {type:'text/plain'}));
                await loadingStep("Подготовка просмотрщика", "Загрузка текстур в GPU и запуск Spine");
                releasePlayer();
                modelName = skeleton.name.replace(/(?:\.skel)?\.(bytes|json|skel)$/i, '');
                $('progress').textContent = '';
                await new Promise((resolve, reject) => {
                    player = new spine.SpinePlayer('player', {
                        ...(isJSON ? {jsonUrl:skeletonKey} : {skelUrl:skeletonKey}),
                        atlasUrl: 'model.atlas',
                        animation: preferredAnimation(data, initialAnimation),
                        rawDataURIs: raw,
                        alpha: true,
                        premultipliedAlpha: usePMA(),
                        backgroundColor: '#00000000',
                        success: p => { player = p; resolve(); },
                        error: (p, message) => reject(Error(String(message).replace(/<br\s*\/?\s*>/gi, ' ')))
                    });
                });
                await loadingStep("Настройка модели", "Применение параметров рендеринга");
                await loadBackground(activeGroup);
                assetType = classifyAsset(skeleton.name, atlas.name, data, atlasText);
                applyAssetRenderDefaults(assetType, files, atlas, textures);
                if(assetType !== 'pixel'){ $('pixelMode').checked=false; $('mirror').checked=false; $('player').classList.remove('pixel-art'); }
                setupAdvanced();
                textureMode();
                status.textContent = modelName + ' • ' + (initialAnimation || 'без анимации') + ' • ' + pages.length + ' текстурных страниц';
                $('png').disabled = false;
                $('video').disabled = !player.animationState.getCurrent(0);
            } catch (e) {
                releasePlayer();
                status.textContent = 'Ошибка загрузки: ' + e.message;
                console.error(e);
            } finally {
                finishLoading();
                busy = false;
                updateExportControls();
                $('loadModel').disabled = false;
                refreshLibrary();
            }
        }
