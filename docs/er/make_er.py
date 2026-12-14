"""Generates docs/er/er-diagram.svg (crow's-foot ER diagram) from the table list below.
Keep in sync with db/schema.sql. Run: python3 docs/er/make_er.py"""
from html import escape
from pathlib import Path

ROW, HEAD, W_PAD = 22, 34, 10
TABLES = {  # name: (x, y, width, [(key, column, type), ...])
    'email_otps': (30, 50, 360, [
        ('PK', 'id', 'serial'), ('FK', 'user_id', 'int → users'), ('', 'purpose', 'text CHECK (2 values)'),
        ('', 'code_hash', 'text (HMAC)'), ('', 'expires_at', 'timestamptz'), ('', 'attempts', 'int'),
        ('', 'used_at', 'timestamptz NULL'), ('', 'created_at', 'timestamptz')]),
    'users': (520, 50, 360, [
        ('PK', 'id', 'serial'), ('', 'full_name', 'text'), ('UQ', 'email', 'text (lowercase)'),
        ('', 'password_hash', 'text (bcrypt)'), ('', 'role', 'text CHECK (3 roles)'),
        ('', 'email_verified_at', 'timestamptz NULL'), ('', 'created_at', 'timestamptz')]),
    'categories': (1180, 50, 320, [
        ('PK', 'id', 'serial'), ('UQ', 'name', 'text'), ('', 'sort_order', 'int')]),
    'products': (1180, 240, 320, [
        ('PK', 'id', 'serial'), ('FK', 'category_id', 'int → categories'), ('UQ', 'name', 'text'),
        ('', 'description', 'text'), ('', 'price', 'int tiyin CHECK ≥ 0'), ('', 'mxik', 'char(17) CHECK 17 digits'),
        ('', 'package_code', 'text'), ('', 'mxik_name', 'text'), ('', 'image_url', 'text NULL'),
        ('', 'is_available', 'boolean'), ('', 'created_at', 'timestamptz')]),
    'orders': (520, 340, 360, [
        ('PK', 'id', 'serial'), ('FK', 'user_id', 'int → users'),
        ('', 'status', 'text CHECK (6 states)'), ('', 'total', 'int tiyin CHECK ≥ 0'),
        ('UQ', 'pickup_code', 'text NULL'), ('', 'picked_up_at', 'timestamptz NULL'), ('', 'created_at', 'timestamptz')]),
    'payments': (30, 340, 360, [
        ('PK', 'id', 'serial'), ('FK', 'order_id', 'int → orders'), ('UQ', 'multicard_uuid', 'text'),
        ('', 'amount', 'int tiyin CHECK ≥ 0'), ('', 'status', 'text CHECK (4 states)'),
        ('', 'receipt_url', 'text NULL'), ('', 'raw_payload', 'jsonb'), ('', 'created_at', 'timestamptz'),
        ('', 'updated_at', 'timestamptz')]),
    'order_items': (920, 640, 320, [
        ('PK FK', 'order_id', 'int → orders'), ('PK FK', 'product_id', 'int → products'),
        ('', 'quantity', 'int CHECK 1–50'), ('', 'unit_price', 'int tiyin (price snapshot)')]),
}


def box(name):
    x, y, w, cols = TABLES[name]
    return x, y, w, HEAD + len(cols) * ROW + W_PAD


def row_y(name, col):
    x, y, w, cols = TABLES[name]
    i = [c[1] for c in cols].index(col)
    return y + HEAD + i * ROW + ROW / 2 + 4


# (parent, child, path points, label, on-delete). Path runs parent -> child; markers: one at start, many at end.
def rels():
    ux, uy, uw, uh = box('users')
    ox, oy, ow, oh = box('orders')
    px, py, pw, ph = box('products')
    cx, cy, cw, ch = box('categories')
    ix, iy, iw, ih = box('order_items')
    ex, ey, ew, eh = box('email_otps')
    ax, ay, aw, ah = box('payments')
    return [
        ('users', 'email_otps', [(ux, row_y('users', 'id')), (ex + ew, row_y('email_otps', 'user_id'))], 'requests', 'CASCADE'),
        ('users', 'orders', [(ux + 180, uy + uh), (ox + 180, oy)], 'places', 'RESTRICT'),
        ('orders', 'payments', [(ox, row_y('orders', 'id')), (ax + aw, row_y('payments', 'order_id'))], 'paid by', 'RESTRICT'),
        ('orders', 'order_items', [(ox + ow, row_y('orders', 'id')), (ox + ow + 20, row_y('orders', 'id')),
                                   (ox + ow + 20, row_y('order_items', 'order_id')), (ix, row_y('order_items', 'order_id'))],
         'contains', 'CASCADE'),
        ('products', 'order_items', [(px + 160, py + ph), (px + 160, iy + 22), (ix + iw, iy + 22)], 'ordered as', 'RESTRICT'),
        ('categories', 'products', [(cx + 160, cy + ch), (px + 160, py)], 'groups', 'RESTRICT'),
    ]


def main():
    W, H = 1530, 830
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" '
           'font-family="Menlo, Consolas, monospace" font-size="12">',
           '<defs>',
           # exactly one (||) — drawn so +x points into the parent box (auto-start-reverse)
           '<marker id="one" viewBox="0 0 20 20" refX="20" refY="10" markerWidth="20" markerHeight="20" '
           'markerUnits="userSpaceOnUse" orient="auto-start-reverse">'
           '<path d="M0 10H20M11 3V17M15 3V17" stroke="#5b3a29" stroke-width="1.6" fill="none"/></marker>',
           # zero or many (o<)
           '<marker id="many" viewBox="0 0 24 20" refX="24" refY="10" markerWidth="24" markerHeight="20" '
           'markerUnits="userSpaceOnUse" orient="auto">'
           '<path d="M0 10H24M12 10L24 2M12 10L24 18" stroke="#5b3a29" stroke-width="1.6" fill="none"/>'
           '<circle cx="7" cy="10" r="3.5" fill="#fff" stroke="#5b3a29" stroke-width="1.6"/></marker>',
           '</defs>',
           f'<rect width="{W}" height="{H}" fill="#fff"/>',
           '<text x="30" y="24" font-family="Georgia, serif" font-size="18" fill="#5b3a29">'
           'Maria Coffee &amp; Bakery — PostgreSQL ER diagram (3NF, money in tiyin)</text>']

    for parent, child, pts, label, on_delete in rels():
        d = 'M' + ' L'.join(f'{x:.0f} {y:.0f}' for x, y in pts)
        out.append(f'<path d="{d}" fill="none" stroke="#5b3a29" stroke-width="1.6" '
                   'marker-start="url(#one)" marker-end="url(#many)"/>')
        # label the longest segment so text never sits on a short stub
        (x1, y1), (x2, y2) = max(zip(pts, pts[1:]), key=lambda s: abs(s[0][0] - s[1][0]) + abs(s[0][1] - s[1][1]))
        if abs(x1 - x2) > abs(y1 - y2):  # horizontal segment: label centred above/below the line
            mx, my = (x1 + x2) / 2, (y1 + y2) / 2
            out.append(f'<text x="{mx:.0f}" y="{my - 10:.0f}" text-anchor="middle" fill="#7a5a47" font-size="11">{label}</text>')
            out.append(f'<text x="{mx:.0f}" y="{my + 26:.0f}" text-anchor="middle" fill="#a08877" font-size="10">ON DELETE {on_delete}</text>')
        else:  # vertical segment: label to the right
            mx, my = x1, (y1 + y2) / 2
            out.append(f'<text x="{mx + 10:.0f}" y="{my - 2:.0f}" fill="#7a5a47" font-size="11">{label}</text>')
            out.append(f'<text x="{mx + 10:.0f}" y="{my + 12:.0f}" fill="#a08877" font-size="10">ON DELETE {on_delete}</text>')

    for name, (x, y, w, cols) in TABLES.items():
        h = HEAD + len(cols) * ROW + W_PAD
        out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="6" fill="#fffaf4" stroke="#5b3a29" stroke-width="1.5"/>')
        out.append(f'<path d="M{x} {y + 6}a6 6 0 0 1 6 -6h{w - 12}a6 6 0 0 1 6 6v{HEAD - 6}h{-w}z" fill="#5b3a29"/>')
        out.append(f'<text x="{x + 12}" y="{y + 22}" fill="#fff" font-weight="bold" font-size="14">{name}</text>')
        for i, (key, col, typ) in enumerate(cols):
            ry = y + HEAD + i * ROW + 15
            if i % 2:
                out.append(f'<rect x="{x + 1}" y="{ry - 15}" width="{w - 2}" height="{ROW}" fill="#f6ece1"/>')
            color = {'PK': '#b8860b', 'FK': '#1f6f8b', 'UQ': '#6a4c93'}.get(key.split()[0] if key else '', '#999')
            out.append(f'<text x="{x + 8}" y="{ry}" fill="{color}" font-size="10" font-weight="bold">{escape(key)}</text>')
            weight = ' font-weight="bold"' if 'PK' in key else ''
            out.append(f'<text x="{x + 52}" y="{ry}" fill="#2b2b2b"{weight}>{escape(col)}</text>')
            out.append(f'<text x="{x + w - 8}" y="{ry}" fill="#6b6b6b" text-anchor="end" font-size="11">{escape(typ)}</text>')

    lx, ly = 30, 690
    out += [f'<g transform="translate({lx},{ly})" font-size="11" fill="#2b2b2b">',
            '<text y="0" font-weight="bold">Legend</text>',
            '<path d="M0 22H70" stroke="#5b3a29" stroke-width="1.6" marker-start="url(#one)" marker-end="url(#many)"/>',
            '<text x="82" y="26">one (parent) — zero or many (child)</text>',
            '<text y="50"><tspan fill="#b8860b" font-weight="bold">PK</tspan> primary key   '
            '<tspan fill="#1f6f8b" font-weight="bold">FK</tspan> foreign key   '
            '<tspan fill="#6a4c93" font-weight="bold">UQ</tspan> unique</text>',
            '<text y="72">All FKs NOT NULL; order_items has a composite PK (order_id, product_id).</text>',
            '<text y="92">Indexes: orders(user_id), orders(status), products(category_id), payments(order_id), email_otps(user_id).</text>',
            '</g>', '</svg>']
    Path(__file__).with_name('er-diagram.svg').write_text('\n'.join(out), encoding='utf-8')


main()
