from flask import Flask, request, jsonify, render_template
import sqlite3

app = Flask(__name__)

DB = "database.db"


# -----------------------
# Database Connection
# -----------------------
def get_db():
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    return conn


# -----------------------
# PAGES
# -----------------------
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/simulator")
def simulator():
    return render_template("simulator.html")


# -----------------------
# TABLES
# -----------------------
@app.route("/api/tables", methods=["GET"])
def get_tables():
    capacity = request.args.get("capacity", type=int)
    conn = get_db()

    if capacity:
        tables = conn.execute(
            "SELECT * FROM tables WHERE capacity >= ?", (capacity,)
        ).fetchall()
    else:
        tables = conn.execute("SELECT * FROM tables").fetchall()

    conn.close()
    return jsonify([dict(row) for row in tables])


@app.route("/api/tables/<int:table_id>", methods=["PUT"])
def update_table(table_id):
    data   = request.json
    status = data["status"]

    conn = get_db()
    conn.execute("UPDATE tables SET status=? WHERE id=?", (status, table_id))
    conn.commit()
    conn.close()
    return jsonify({"success": True})


# -----------------------
# MENU
# -----------------------
@app.route("/api/menu", methods=["GET"])
def get_menu():
    conn = get_db()
    menu = conn.execute("SELECT * FROM menu WHERE available=1").fetchall()
    conn.close()
    return jsonify([dict(row) for row in menu])


@app.route("/api/menu", methods=["POST"])
def add_menu():
    data = request.json
    conn = get_db()
    conn.execute(
        "INSERT INTO menu (name, price, category) VALUES (?, ?, ?)",
        (data["name"], data["price"], data.get("category", "Menu"))
    )
    conn.commit()
    conn.close()
    return jsonify({"success": True})


# -----------------------
# ORDERS
# -----------------------
@app.route("/api/orders", methods=["GET"])
def get_orders():
    conn = get_db()
    # Join with tables for table_number; include order items as JSON-style aggregate
    orders = conn.execute("""
        SELECT orders.*, tables.number AS table_number
        FROM orders
        JOIN tables ON orders.table_id = tables.id
        WHERE orders.status NOT IN ('paid')
        ORDER BY orders.created_at DESC
    """).fetchall()

    result = []
    for o in orders:
        row = dict(o)
        # Fetch items for this order so the KDS can display them
        items = conn.execute(
            "SELECT name, price, quantity FROM order_items WHERE order_id=?",
            (o["id"],)
        ).fetchall()
        row["items"] = [dict(i) for i in items]
        result.append(row)

    conn.close()
    return jsonify(result)


@app.route("/api/orders", methods=["POST"])
def create_order():
    data     = request.json
    table_id = data["tableId"]
    items    = data.get("items", [])

    conn   = get_db()
    cursor = conn.cursor()

    cursor.execute(
        "INSERT INTO orders (table_id, status) VALUES (?, ?)",
        (table_id, "pending")
    )
    order_id = cursor.lastrowid

    for item in items:
        cursor.execute(
            "INSERT INTO order_items (order_id, name, price, quantity) VALUES (?, ?, ?, ?)",
            (order_id, item["name"], item["price"], item.get("quantity", 1))
        )

    conn.execute("UPDATE tables SET status='occupied' WHERE id=?", (table_id,))

    conn.commit()
    conn.close()
    return jsonify({"id": order_id})


# -----------------------
# UPDATE ORDER STATUS
# -----------------------
@app.route("/api/orders/<int:order_id>", methods=["PUT"])
def update_order(order_id):
    data   = request.json
    status = data["status"]

    conn = get_db()
    conn.execute("UPDATE orders SET status=? WHERE id=?", (status, order_id))
    conn.commit()
    conn.close()
    return jsonify({"success": True})


# -----------------------
# START PREP
# -----------------------
@app.route("/api/orders/<int:order_id>/prep", methods=["POST"])
def start_prep(order_id):
    conn = get_db()
    conn.execute("UPDATE orders SET status='preparing' WHERE id=?", (order_id,))
    conn.commit()
    conn.close()
    return jsonify({"success": True})


# -----------------------
# BILLING
# -----------------------
@app.route("/api/bill/<int:order_id>", methods=["GET"])
def generate_bill(order_id):
    conn  = get_db()
    items = conn.execute(
        "SELECT * FROM order_items WHERE order_id=?", (order_id,)
    ).fetchall()

    total = sum(item["price"] * item["quantity"] for item in items)
    conn.close()
    return jsonify({"items": [dict(i) for i in items], "total": total})


# -----------------------
# PAYMENT
# -----------------------
@app.route("/api/pay", methods=["POST"])
def pay_order():
    data     = request.json
    order_id = data["order_id"]
    amount   = data["amount"]
    method   = data.get("method", "upi")

    conn = get_db()

    conn.execute(
        "INSERT INTO payments (order_id, amount, payment_method) VALUES (?, ?, ?)",
        (order_id, amount, method)
    )

    conn.execute("""
        UPDATE orders SET status='paid'
        WHERE table_id = (SELECT table_id FROM orders WHERE id=?)
        AND status != 'paid'
    """, (order_id,))
    
    # Mark table as needing cleaning (not immediately available)
    conn.execute("""
        UPDATE tables
        SET status = 'cleaning'
        WHERE id = (SELECT table_id FROM orders WHERE id=?)
    """, (order_id,))

    conn.commit()
    conn.close()
    return jsonify({"success": True})


# -----------------------
# TRANSACTIONS  ← was missing, caused 404
# -----------------------
@app.route("/api/transactions", methods=["GET"])
def get_transactions():
    conn = get_db()
    rows = conn.execute("""
        SELECT
            payments.id,
            payments.order_id,
            payments.amount,
            payments.payment_method,
            payments.paid_at,
            tables.number AS table_number
        FROM payments
        JOIN orders ON payments.order_id = orders.id
        JOIN tables ON orders.table_id   = tables.id
        ORDER BY payments.paid_at DESC
        LIMIT 10
    """).fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


# -----------------------
# ADMIN STATS
# -----------------------
@app.route("/api/admin", methods=["GET"])
def admin_stats():
    conn = get_db()

    revenue = conn.execute(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM payments"
    ).fetchone()["total"]

    orders_count = conn.execute(
        "SELECT COUNT(*) AS count FROM orders WHERE status = 'paid'"
    ).fetchone()["count"]

    active_tables = conn.execute(
        "SELECT COUNT(*) AS count FROM tables WHERE status != 'available'"
    ).fetchone()["count"]

    # Real performance counts
    perf_chef = conn.execute(
        "SELECT COUNT(*) AS count FROM orders WHERE status IN ('ready','delivered','paid')"
    ).fetchone()["count"]

    perf_server = conn.execute(
        "SELECT COUNT(*) AS count FROM orders WHERE status IN ('delivered','paid')"
    ).fetchone()["count"]

    perf_cleaner = conn.execute(
        "SELECT COUNT(*) AS count FROM orders WHERE status = 'paid'"
    ).fetchone()["count"]

    conn.close()
    return jsonify({
        "revenue":       revenue,
        "orders":        orders_count,
        "active_tables": active_tables,
        "perf_chef":     perf_chef,
        "perf_server":   perf_server,
        "perf_cleaner":  perf_cleaner
    })


# -----------------------
# RUN
# -----------------------
if __name__ == "__main__":
    app.run(debug=True)
