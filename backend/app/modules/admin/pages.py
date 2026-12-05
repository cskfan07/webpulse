from html import escape
from hashlib import sha256
from base64 import b64encode
from fastapi.responses import HTMLResponse
from app.modules.products.service import specifications, gallery


def e(value):
    return escape(str(value), quote=True)


STYLE = '''*{box-sizing:border-box}body{font:15px/1.55 system-ui,sans-serif;margin:0;background:#f5f5ef;color:#20352d}header{background:#153b30;color:white;padding:18px 5%;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}header a{color:white;text-decoration:none}main{max-width:1100px;margin:auto;padding:28px 18px 60px}h1{font-size:30px;letter-spacing:-.04em;margin:0 0 10px}p{color:#53685f}a{color:#176353}form{margin:0}button,.button{background:#176353;color:white;border:0;border-radius:7px;padding:11px 17px;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}button:disabled{opacity:.55;cursor:not-allowed}button.secondary{background:#e4ebe4;color:#244438}header button{background:#34594b}label{display:block;font-weight:600;margin:13px 0 5px}input,textarea,select{display:block;width:100%;font:inherit;padding:10px;border:1px solid #b9c7be;border-radius:6px;background:white;color:#20352d}textarea{min-height:90px;resize:vertical}.panel{padding:22px;background:#fff;border:1px solid #dce4db;border-radius:12px;margin:20px 0}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.toolbar{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}.scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;white-space:nowrap}td,th{text-align:left;padding:10px;border-bottom:1px solid #e0e8e1}td img{width:65px;height:45px;object-fit:contain;vertical-align:middle;margin-right:10px}.muted{font-size:13px;color:#53685f}.login{max-width:430px;margin:35px auto}.gallery{display:flex;gap:12px;flex-wrap:wrap}.add-media{display:inline-block;background:#e4ebe4;border-radius:7px;color:#153b30;padding:10px 16px;cursor:pointer}.gallery img{width:150px;height:100px;object-fit:contain;border:1px solid #e0e8e1;border-radius:7px}.error{color:#9b2c28}.notice{padding:12px;background:#edf4ed;border-radius:6px}@media(max-width:600px){.grid{grid-template-columns:1fr}main{padding:20px 12px}.panel{padding:15px}}'''


# Fixed script only; CSP authorizes its exact SHA-256, never arbitrary inline JS.
MEDIA_FORM_SCRIPT = """(()=>{const form=document.querySelector('[data-media-upload]');if(!form)return;let pending=false;form.addEventListener('submit',event=>{if(pending){event.preventDefault();return;}const action=event.submitter?.value;if(action!=='append'&&action!=='upload'){return;}pending=true;const input=document.createElement('input');input.type='hidden';input.name='action';input.value=action;form.append(input);form.querySelectorAll('button').forEach(button=>button.disabled=true);document.querySelector('[data-media-progress]').hidden=false;});window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});})();"""
MEDIA_SCRIPT_HASH = b64encode(sha256(MEDIA_FORM_SCRIPT.encode()).digest()).decode()


def page(title, content, signed_in=True, status=200):
    nav = '<a href="/admin">Products</a><a href="/admin/orders">Orders</a><form action="/admin/logout" method="post"><button>Sign out</button></form>' if signed_in else ''
    return HTMLResponse(f'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{e(title)} | PulseStore</title><style>{STYLE}</style><header><a href="/admin"><strong>PulseStore</strong> / Administration</a>{nav}</header><main>{content}</main></html>', status_code=status)


def media_busy_page(product_id):
    return page('Media processing in progress', f'<section class="panel"><h1>Media processing in progress</h1><p>Another clip is being processed. This upload was not accepted. Reopen the product to check the current status before selecting your file again.</p><a class="button" href="/admin/products/{e(product_id)}#media">Back to media gallery</a></section>', status=409)


def login_page(error=''):
    from app.modules.accounts.hardening import enabled
    code = '<label for="code">Authenticator code</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required>' if enabled() else ''
    return page('Operator sign-in', f'<section class="panel login"><h1>Operator sign-in</h1><p>Separate from customer accounts.</p><p class="error">{e(error)}</p><form method="post" action="/admin/login"><label for="password">Admin password</label><input id="password" type="password" name="password" required maxlength="128" autocomplete="current-password">{code}<p><button>Sign in</button></p></form></section>', False, 401 if error else 200)


def listing(records, categories, saved=False, new_orders=0):
    rows = ''.join(f'<tr><td><img src="{e(record.high_image)}" alt="">{e(record.name)}</td><td>{e(record.category.name)}</td><td>₹{record.price_inr:,}</td><td>{stock if stock is not None else "Missing"}</td><td>{"Published" if record.is_active else "Hidden"}</td><td><a href="/admin/products/{e(record.id)}">Edit</a></td></tr>' for record, stock in records)
    message = '<p class="notice">Catalog change saved.</p>' if saved else ''
    orders_notice = f'<p class="notice"><a href="/admin/orders?status=confirmed">{new_orders} new COD orders</a> awaiting processing.</p>' if new_orders else ''
    return page('Products', f'<div class="toolbar"><div><h1>Product catalog</h1><p>{len(records)} products · {len(categories)} categories</p></div><a class="button" href="/admin/products/new">+ Add product</a></div>{message}{orders_notice}<section class="panel scroll"><table><thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Visibility</th><th>Action</th></tr></thead><tbody>{rows}</tbody></table></section><section class="panel"><h2>Categories</h2><p>{e(", ".join(c.name for c in categories))}</p><form action="/admin/categories" method="post"><label for="name">New category name</label><input id="name" name="name" maxlength="100" required><p><button>Add category</button></p></form></section>')


def product_form(record, inventory, categories, media_busy=False):
    editing = record is not None
    def value(key, default=''):
        return e(getattr(record, key, default)) if editing else e(default)
    options = ''.join(f'<option value="{e(c.id)}"{" selected" if editing and record.category_id==c.id else ""}>{e(c.name)}</option>' for c in categories)
    specs = e('\n'.join(f'{s.label}: {s.value}' for s in specifications(record))) if editing else ''
    images = ''.join(f'<img src="{e(v.high.path)}" alt="{e(v.label)}">' for v in gallery(record)) if editing else ''
    if editing and not images:
        images = f'<img src="{e(record.high_image)}" alt="Current image">'
    version = f'<input type="hidden" name="version" value="{inventory.version}">' if editing else ''
    action = f'/admin/products/{e(record.id)}' if editing else '/admin/products/new'
    stock = inventory.stock if editing else 0
    published = not editing or record.is_active
    video_panel = '<section class="panel"><h2>Media gallery</h2><p>Save your product first, then add more images and videos.</p></section>'
    if editing:
        disabled = " disabled" if media_busy else ""
        busy_notice = f'<p class="notice" role="status">Media processing is in progress. <a href="{action}">Refresh status</a> before adding another clip.</p>' if media_busy else ""
        raw = record.presentation.video if record.presentation is not None else None
        clips = raw if isinstance(raw,list) else [raw] if raw else []
        status = f'{len(clips)} uploaded clips' if clips else 'No uploaded clip (bundled demonstration may be available)' if raw is None else 'Video removed'
        def action_button(endpoint, action_name, index, label):
            return f'<form method="post" action="{action}/{endpoint}" enctype="multipart/form-data">{version}<input type="hidden" name="action" value="{action_name}"><input type="hidden" name="index" value="{index}"><button class="secondary"{disabled if endpoint=="video" else ""}>{label}</button></form>'
        image_cards = ''.join(f'<div><img src="{e(v.high.path)}" alt="{e(v.label)}"><p>{e(v.label)}</p>{action_button("gallery","cover",i,"Make cover") if i else ""}{action_button("gallery","remove",i,"Remove") if i else ""}</div>' for i,v in enumerate(gallery(record)))
        clip_cards = ''.join(f'<div class="toolbar"><span>Clip {i+1} · {v["duration"]}s · {"Audio" if "mp4a" in v["high"]["mime"] else "Silent"}</span>{action_button("video","remove",i,"Remove clip")}</div>' for i,v in enumerate(clips))
        if not clips and raw is None:
            clip_cards=action_button('video','remove',0,'Hide bundled demo')
        video_panel=f'''<section class="panel"><h2>Image gallery</h2><p>Up to 12 images. Add up to 4 at a time (5 MiB each). Each image becomes high and low WebP.</p><div class="gallery">{image_cards}</div><form action="{action}/gallery" method="post" enctype="multipart/form-data">{version}<input type="hidden" name="action" value="append"><label class="add-media" for="gallery-images">＋ Add images</label><input id="gallery-images" type="file" name="images" multiple accept=".jpg,.jpeg,.png,.webp,.bmp,.tiff,.tif,.gif" required><p><button>Save selected images</button></p></form></section><section class="panel"><h2 id="media">Video and audio gallery</h2><p class="notice">{e(status)}</p>{busy_notice}{clip_cards}<p>Up to 6 uploaded clips, one at a time. MP4, MOV, GIF, WebM, MKV, AVI or MP3 (25 MiB; up to 60s). Clips are normalized to 720p / 360p with AAC audio when present. MP3 becomes a clip with a plain background.</p><form data-media-upload action="{action}/video" method="post" enctype="multipart/form-data">{version}<label class="add-media" for="video">＋ Add media</label><input id="video" type="file" name="video" accept=".mp4,.mov,.gif,.webm,.mkv,.avi,.mp3" required><p><button name="action" value="append"{disabled}>Add clip</button> <button class="secondary" name="action" value="upload"{disabled}>Upload / replace video</button></p><p data-media-progress role="status" hidden>Uploading and processing media… Keep this page open until the result appears.</p></form><script>{MEDIA_FORM_SCRIPT}</script></section>'''
    return page('Edit product' if editing else 'Add product', f''' <a href="/admin">← All products</a><h1>{'Edit product' if editing else 'Add product'}</h1><form class="panel" action="{action}" method="post" enctype="multipart/form-data">{version}<div class="grid"><div><label for="name">Product name</label><input id="name" name="name" maxlength="200" required value="{value('name')}"></div><div><label for="category">Category</label><select id="category" name="category_id" required>{options}</select></div><div><label for="price">Price (INR)</label><input id="price" type="number" min="0" max="2147483647" name="price_inr" required value="{value('price_inr',0)}"></div><div><label for="stock">Stock quantity</label><input id="stock" type="number" min="0" max="1000000" name="stock" required value="{stock}"></div></div><label for="description">Description</label><textarea id="description" name="description" maxlength="2000" required>{value('description')}</textarea><label for="specifications">Specifications</label><textarea id="specifications" name="specifications" maxlength="6000" placeholder="Display: 14 inches&#10;Memory: 16 GB">{specs}</textarea><p class="muted">One Label: value per line; maximum 20.</p><label for="active">Visibility</label><select id="active" name="active"><option value="1"{' selected' if published else ''}>Published</option><option value="0"{' selected' if not published else ''}>Hidden (draft)</option></select><h2>Product images</h2><div class="gallery">{images}</div><div class="grid"><div><label for="primary">Primary image</label><input id="primary" type="file" name="primary" accept=".jpg,.jpeg,.png,.webp,.bmp,.tiff,.tif,.gif"{' required' if not editing else ''}></div><div><label for="detail">Optional detail image</label><input id="detail" type="file" name="detail" accept=".jpg,.jpeg,.png,.webp,.bmp,.tiff,.tif,.gif"></div></div><p class="muted">Static JPEG, PNG, WebP, BMP, TIFF or GIF; maximum 5 MiB / 16 MP per image. High and low WebP variants generated automatically. {'Leave both blank to retain current gallery. Uploading a primary replaces the image gallery. Use Add images below to append without replacing.' if editing else 'Choose Hidden to save a draft.'}</p><button>Save product</button></form>{video_panel}''')
