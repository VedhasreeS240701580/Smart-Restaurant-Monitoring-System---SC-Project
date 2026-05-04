document.addEventListener('DOMContentLoaded', () => {

    // --- STATE ---
    let selectedTable   = null;   // { id, number }
    let cart            = [];
    let currentOrderId  = null;
    let sessionTotal    = 0;      // Accumulates across multiple "Order More" rounds
    let currentRoundTotal = 0;    // Total for the current cart round only

    // --- HELPERS: Toast & Story Modal ---

    function showToast(msg, type = 'info') {
        const container = document.getElementById('toast-container');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerText = msg;
        container.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }

    function showStoryModal(title, desc, nextView, nextViewLabel) {
        document.getElementById('story-title').innerText = title;
        document.getElementById('story-desc').innerText  = desc;

        const btn = document.getElementById('story-next-btn');
        btn.innerHTML = `Switch to ${nextViewLabel} <i class="ph-bold ph-arrow-right"></i>`;
        btn.onclick = () => {
            document.getElementById('story-overlay').style.display = 'none';
            switchTo(nextView, nextViewLabel);
        };

        document.getElementById('story-overlay').style.display = 'flex';
    }

    // --- VIEW SWITCHING ---

    function switchTo(viewId, label) {
        document.querySelectorAll('.role-btn').forEach(b => b.classList.remove('active'));
        const btn = document.querySelector(`[data-view="${viewId}"]`);
        if (btn) btn.classList.add('active');

        document.querySelectorAll('.view-panel').forEach(v => v.classList.remove('active'));
        document.getElementById(`view-${viewId}`).classList.add('active');

        const title = label || (btn ? btn.innerText.replace(/[0-9]/g, '').trim() : '');
        document.getElementById('current-view-title').innerText = title;

        // Load data for the view being switched into
        if (viewId === 'chef')    { loadChefOrders();  hideBadge('chef-badge');    }
        if (viewId === 'server')  { loadServerTasks(); hideBadge('server-badge');  }
        if (viewId === 'cleaner') { loadCleanerTasks(); hideBadge('cleaner-badge'); }
        if (viewId === 'admin')   { loadAdminStats();  hideBadge('admin-badge');   }
    }

    // Wire sidebar buttons
    document.querySelectorAll('.role-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            switchTo(btn.dataset.view);
        });
    });

    // --- BADGE HELPERS ---

    function showBadge(id, count) {
        const el = document.getElementById(id);
        if (!el) return;
        el.innerText     = count;
        el.style.display = 'inline-block';
    }

    function hideBadge(id) {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    }

    function incrementBadge(id) {
        const el = document.getElementById(id);
        if (!el) return;
        const n = (parseInt(el.innerText) || 0) + 1;
        el.innerText     = n;
        el.style.display = 'inline-block';
    }

    // ============================================================
    // KIOSK — Customer arrives
    // ============================================================

    async function loadTables() {
        let members = parseInt(document.getElementById('member-count').value) || 2;

        document.getElementById('table-results').style.display          = 'block';
        document.getElementById('display-member-count').innerText = members;

        const res    = await fetch('/api/tables');
        const tables = await res.json();

        const grid = document.getElementById('tables-grid-kiosk');
        grid.innerHTML = '';

        const filtered = tables.filter(t => t.capacity >= members);

        if (filtered.length === 0) {
            grid.innerHTML = '<p class="text-muted">No tables large enough found.</p>';
            return;
        }

        filtered.forEach(t => {
            const slot = document.createElement('div');
            slot.className = `table-slot ${t.status}`;

            let icon = 'ph-armchair';
            if (t.capacity >= 8)      icon = 'ph-users-three';
            else if (t.capacity >= 4) icon = 'ph-users';

            slot.innerHTML = `
                <i class="ph ${icon}"></i>
                <span class="table-num">T${t.number}</span>
                <span class="table-cap">Seats ${t.capacity}</span>
                <span style="font-size:0.7rem;font-weight:bold;text-transform:uppercase;">${t.status}</span>
            `;

            if (t.status === 'available') {
                slot.addEventListener('click', () => selectTable(t));
            }
            grid.appendChild(slot);
        });
    }

    document.getElementById('find-tables-btn').onclick = loadTables;

    async function selectTable(table) {
        selectedTable = table;

        // Mark table occupied in DB
        await fetch(`/api/tables/${table.id}`, {
            method:  'PUT',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ status: 'occupied' })
        });

        // Reset tablet state
        cart              = [];
        sessionTotal      = 0;
        currentRoundTotal = 0;
        currentOrderId    = null;
        resetCheckoutPanes();
        renderCart();

        document.getElementById('tablet-table-display').innerText     = `Table ${table.number}`;
        document.getElementById('customer-status-badge').innerText    = 'Browsing Menu';
        document.getElementById('customer-status-badge').style.background = '';
        document.getElementById('send-kitchen-btn').style.display     = 'block';
        document.getElementById('send-kitchen-btn').disabled          = true;
        document.getElementById('post-delivery-actions').style.display = 'none';

        // Reload kiosk grid to show the table as occupied
        loadTables();

        showStoryModal(
            'Table Selected!',
            `You have claimed Table ${table.number}. Let's switch to the Customer Tablet so you can order food.`,
            'tablet', 'Customer Tablet'
        );

        loadMenu();
    }

    // ============================================================
    // TABLET — Menu & Cart
    // ============================================================

    async function loadMenu() {
        const res  = await fetch('/api/menu');
        const menu = await res.json();

        const container = document.getElementById('menu-area');
        container.innerHTML = '';

        // Group by category
        const categories = [...new Set(menu.map(i => i.category || 'Menu'))];

        categories.forEach(cat => {
            const catDiv = document.createElement('div');
            catDiv.className = 'menu-category';
            catDiv.innerHTML = `<h4>${cat}</h4>`;

            menu.filter(i => (i.category || 'Menu') === cat).forEach(item => {
                const card = document.createElement('div');
                card.className = 'menu-item-card';
                card.innerHTML = `
                    <div>
                        <div class="mi-title">${item.name}</div>
                        <div class="mi-price">₹${item.price}</div>
                    </div>
                    <button class="add-btn"><i class="ph-bold ph-plus"></i></button>
                `;
                card.querySelector('.add-btn').addEventListener('click', () => addToCart(item));
                catDiv.appendChild(card);
            });

            container.appendChild(catDiv);
        });
    }

    function addToCart(item) {
        const existing = cart.find(i => i.id === item.id);
        if (existing) existing.quantity++;
        else cart.push({ ...item, quantity: 1 });
        renderCart();
    }

    function removeFromCart(itemId) {
        const idx = cart.findIndex(i => i.id === itemId);
        if (idx > -1) {
            if (cart[idx].quantity > 1) cart[idx].quantity--;
            else cart.splice(idx, 1);
        }
        renderCart();
    }

    function renderCart() {
        const list    = document.getElementById('cart-items');
        const totalEl = document.getElementById('cart-total');
        list.innerHTML = '';
        currentRoundTotal = 0;

        if (cart.length === 0) {
            list.innerHTML = '<p class="empty-cart">Cart is empty</p>';
            document.getElementById('send-kitchen-btn').disabled = true;
        } else {
            document.getElementById('send-kitchen-btn').disabled = false;
            cart.forEach(item => {
                currentRoundTotal += item.price * item.quantity;
                const div = document.createElement('div');
                div.className = 'cart-item';
                div.innerHTML = `
                    <div style="flex:1;">
                        <span style="font-weight:600;">${item.quantity}x</span> ${item.name}
                    </div>
                    <div style="display:flex;gap:10px;align-items:center;">
                        <span>₹${item.price * item.quantity}</span>
                        <i class="ph-bold ph-x text-red" style="cursor:pointer;"></i>
                    </div>
                `;
                div.querySelector('.ph-x').addEventListener('click', () => removeFromCart(item.id));
                list.appendChild(div);
            });
        }

        totalEl.innerText = `₹${currentRoundTotal}`;
    }

    // Send to Kitchen
    document.getElementById('send-kitchen-btn').onclick = async () => {
        if (cart.length === 0) return;

        const res = await fetch('/api/orders', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({
                tableId: selectedTable.id,
                items:   cart.map(i => ({ name: i.name, price: i.price, quantity: i.quantity }))
            })
        });

        const data = await res.json();

        // If this is the first order this session, store the ID for billing
        if (!currentOrderId) currentOrderId = data.id;

        // Accumulate into session total
        sessionTotal += currentRoundTotal;

        cart = [];
        renderCart();

        document.getElementById('customer-status-badge').innerText         = 'Order Sent to Kitchen';
        document.getElementById('customer-status-badge').style.background  = 'var(--accent-blue)';
        document.getElementById('customer-status-badge').style.color       = 'white';
        document.getElementById('send-kitchen-btn').style.display          = 'none';
        document.getElementById('post-delivery-actions').style.display     = 'none';

        incrementBadge('chef-badge');

        showStoryModal(
            'Order Sent to Kitchen!',
            `Table ${selectedTable.number} sent their order. Switch to the Chef KDS to see the ticket arrive instantly.`,
            'chef', 'Chef KDS'
        );
    };

    // Order More Items
    document.getElementById('order-again-btn').onclick = () => {
        document.getElementById('post-delivery-actions').style.display  = 'none';
        document.getElementById('send-kitchen-btn').style.display       = 'block';
        document.getElementById('send-kitchen-btn').disabled            = true;
        document.getElementById('customer-status-badge').innerText      = 'Browsing Menu';
        document.getElementById('customer-status-badge').style.background = '';
        document.getElementById('customer-status-badge').style.color   = '';
        cart = [];
        renderCart();
        showToast('You can now add more items to your tab!');
    };

    // Generate Bill
    document.getElementById('generate-bill-btn').onclick = () => {
        document.querySelector('.cart-summary').style.display = 'none';
        document.getElementById('checkout-pane').style.display = 'flex';
        document.getElementById('checkout-total').innerText   = `₹${sessionTotal}`;
    };

    // Simulate Payment
    document.getElementById('sim-pay-btn').onclick = async () => {
        await fetch('/api/pay', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({
                order_id: currentOrderId,
                amount:   sessionTotal,
                method:   'upi'
            })
        });

        document.getElementById('checkout-pane').style.display = 'none';
        document.getElementById('receipt-pane').style.display  = 'flex';

        document.getElementById('sms-order-id').innerText = `#ORD-${currentOrderId}`;
        document.getElementById('sms-total').innerText    = `₹${sessionTotal}`;
        document.getElementById('sms-link-id').innerText  = currentOrderId;

        incrementBadge('cleaner-badge');
        incrementBadge('admin-badge');

        showStoryModal(
            'Payment Received!',
            `Money has entered the restaurant's account! Check the Admin Dashboard to see the live revenue spike — then switch to Cleaner to turn the table around.`,
            'admin', 'Admin Dashboard'
        );

        loadAdminStats();
        loadCleanerTasks();
    };

    // SMS Receipt — Send
    document.getElementById('send-receipt-btn').onclick = () => {
        const phone = document.getElementById('receipt-phone').value.trim();
        if (!/^\d{10}$/.test(phone)) {
            showToast('Please enter a valid 10-digit mobile number.', 'warning');
            return;
        }
        document.getElementById('receipt-options').style.display = 'none';
        document.getElementById('sms-simulation').style.display  = 'block';
        showToast('SMS receipt sent! 📱', 'success');
    };

    // SMS Receipt — Skip
    document.getElementById('skip-receipt-btn').onclick = () => {
        document.getElementById('receipt-options').style.display = 'none';
        document.getElementById('sms-simulation').innerHTML =
            `<p class="text-sm text-center text-muted">Receipt skipped. Thank you for visiting!</p>`;
        document.getElementById('sms-simulation').style.display = 'block';
    };

    // Receipt download link
    document.getElementById('sms-link').addEventListener('click', (e) => {
        e.preventDefault();
        showToast('Downloading receipt...', 'success');
    });

    function resetCheckoutPanes() {
        const cartSummary = document.querySelector('.cart-summary');
        if (cartSummary) cartSummary.style.display = 'block';
        document.getElementById('checkout-pane').style.display  = 'none';
        document.getElementById('receipt-pane').style.display   = 'none';
        document.getElementById('sms-simulation').style.display = 'none';
        document.getElementById('receipt-phone').value          = '';
        document.getElementById('receipt-options').style.display = 'block';
    }

    // ============================================================
    // CHEF — Kitchen Display System
    // ============================================================

    async function loadChefOrders() {
        const res    = await fetch('/api/orders');
        const orders = await res.json();

        const newCol  = document.getElementById('kds-new-orders');
        const prepCol = document.getElementById('kds-prep-orders');
        newCol.innerHTML  = '';
        prepCol.innerHTML = '';

        const pending   = orders.filter(o => o.status === 'pending');
        const preparing = orders.filter(o => o.status === 'preparing');

        if (pending.length === 0)
            newCol.innerHTML = '<p class="empty-state">No new orders</p>';

        if (preparing.length === 0)
            prepCol.innerHTML = '<p class="empty-state">No active prep</p>';

        pending.forEach(o => {
            const ticket = buildTicket(o, 'Start Preparing', () => startPrep(o.id));
            newCol.appendChild(ticket);
        });

        preparing.forEach(o => {
            const ticket = buildTicket(o, 'Mark as Done ✓', () => markReady(o.id), true);
            prepCol.appendChild(ticket);
        });
    }

    function buildTicket(order, btnLabel, onBtnClick, isPrepMode = false) {
        const div = document.createElement('div');
        div.className = `ticket${isPrepMode ? ' prep-mode' : ''}`;

        // Fetch items for this order to display in the ticket
        const itemsHTML = order.items
            ? order.items.map(i => `<div class="t-item"><span class="t-qty">${i.quantity}x</span> <span>${i.name}</span></div>`).join('')
            : `<div class="t-item">Order #${order.id}</div>`;

        div.innerHTML = `
            <div class="ticket-header">
                <span>Table ${order.table_number || order.table_id}</span>
                <span>#ORD-${order.id}</span>
            </div>
            <div class="ticket-body">${itemsHTML}</div>
            <div class="ticket-footer">
                <button class="btn btn-${isPrepMode ? 'success' : 'primary'} w-full mt-4">${btnLabel}</button>
            </div>
        `;
        div.querySelector('button').addEventListener('click', onBtnClick);
        return div;
    }

    async function startPrep(id) {
        await fetch(`/api/orders/${id}/prep`, { method: 'POST' });
        loadChefOrders();
        showToast(`Order #${id} is now being prepared.`);
    }

    async function markReady(id) {
        await fetch(`/api/orders/${id}`, {
            method:  'PUT',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ status: 'ready' })
        });

        incrementBadge('server-badge');
        loadChefOrders();

        showStoryModal(
            'Food is Ready!',
            'The chef finished cooking. A notification goes to the server — switch to Server Alerts to deliver it.',
            'server', 'Server Alerts'
        );
    }

    // ============================================================
    // SERVER — Delivery Tasks
    // ============================================================

    async function loadServerTasks() {
        const res    = await fetch('/api/orders');
        const orders = await res.json();

        const list  = document.getElementById('server-tasks');
        list.innerHTML = '';

        const ready = orders.filter(o => o.status === 'ready');

        if (ready.length === 0) {
            list.innerHTML = '<p class="empty-state">No pending deliveries. Good job!</p>';
            return;
        }

        ready.forEach(o => {
            const card = document.createElement('div');
            card.className = 'server-task-card';
            card.innerHTML = `
                <div class="task-info">
                    <h4><i class="ph-bold ph-bell-ringing"></i> Food Ready!</h4>
                    <p style="font-weight:600;">Deliver to: Table ${o.table_number || o.table_id}</p>
                    <p class="text-sm text-muted">Order #${o.id}</p>
                </div>
                <div>
                    <button class="btn btn-primary">Delivered</button>
                </div>
            `;
            card.querySelector('button').addEventListener('click', () => markDelivered(o.id));
            list.appendChild(card);
        });
    }

    async function markDelivered(id) {
        await fetch(`/api/orders/${id}`, {
            method:  'PUT',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ status: 'delivered' })
        });

        loadServerTasks();

        document.getElementById('customer-status-badge').innerText        = 'Enjoy your meal!';
        document.getElementById('customer-status-badge').style.background = 'var(--success-green)';
        document.getElementById('customer-status-badge').style.color      = 'white';
        document.getElementById('post-delivery-actions').style.display    = 'flex';
        document.getElementById('send-kitchen-btn').style.display         = 'none';

        showStoryModal(
            'Food Delivered!',
            'The server dropped off the food. The customer can now Order More or Generate Bill — switch to Customer Tablet.',
            'tablet', 'Customer Tablet'
        );
    }

    // ============================================================
    // CLEANER — Table Turnover
    // ============================================================

    async function loadCleanerTasks() {
        const res    = await fetch('/api/tables');
        const tables = await res.json();

        const list      = document.getElementById('cleaner-tasks');
        const floorPlan = document.getElementById('floor-plan-status');
        list.innerHTML      = '';
        floorPlan.innerHTML = '';

        const dirty = tables.filter(t => t.status === 'cleaning' || t.status === 'delivered' || t.status === 'ordered');

        if (dirty.length === 0) {
            list.innerHTML = '<p class="empty-state">All tables are clean!</p>';
        } else {
            dirty.forEach(t => {
                const card = document.createElement('div');
                card.className = 'cleaner-task-card';
                card.innerHTML = `
                    <div class="task-info">
                        <h4><i class="ph-bold ph-broom"></i> Cleaning Required</h4>
                        <p style="font-weight:600;">Table ${t.number}</p>
                    </div>
                    <div>
                        <button class="btn btn-primary">Mark Cleaned</button>
                    </div>
                `;
                card.querySelector('button').addEventListener('click', () => markCleaned(t.id));
                list.appendChild(card);
            });
        }

        // Floor plan
        tables.forEach(t => {
            const slot = document.createElement('div');
            slot.className = `table-slot ${t.status}`;
            slot.innerHTML = `<span class="table-num">T${t.number}</span><span class="table-cap" style="font-size:0.6rem">${t.status}</span>`;
            floorPlan.appendChild(slot);
        });
    }

    async function markCleaned(tableId) {
        await fetch(`/api/tables/${tableId}`, {
            method:  'PUT',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ status: 'available' })
        });
        loadCleanerTasks();
        showToast(`Table marked clean and available.`, 'success');
        incrementBadge('admin-badge');
    }

    // ============================================================
    // ADMIN — Stats & Transactions
    // ============================================================

    async function loadAdminStats() {
        const res  = await fetch('/api/admin');
        const data = await res.json();

        document.getElementById('admin-revenue').innerText       = `₹${data.revenue}`;
        document.getElementById('admin-orders-count').innerText  = data.orders;
        document.getElementById('admin-active-tables').innerText = data.active_tables;
        document.getElementById('perf-chef').innerText           = data.perf_chef;
        document.getElementById('perf-server').innerText         = data.perf_server;
        document.getElementById('perf-cleaner').innerText        = data.perf_cleaner;

        loadTransactions();
    }

    async function loadTransactions() {
        const res  = await fetch('/api/transactions');
        const rows = await res.json();

        const tbody   = document.getElementById('admin-trans-tbody');
        const emptyEl = document.getElementById('empty-trans');
        tbody.innerHTML = '';

        if (rows.length === 0) {
            emptyEl.style.display = 'block';
            return;
        }

        emptyEl.style.display = 'none';
        rows.forEach(o => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td style="font-weight:600;color:var(--accent-blue);">#ORD-${o.order_id}</td>
                <td class="text-sm text-muted">${new Date(o.paid_at + 'Z').toLocaleString()}</td>
                <td>T${o.table_number}</td>
                <td class="text-sm">${o.phone || 'Walk-In'}</td>
                <td style="font-weight:600;">₹${o.amount}</td>
                <td><span class="status-badge paid">PAID</span></td>
            `;
            tbody.appendChild(tr);
        });
    }

    // ============================================================
    // INIT
    // ============================================================
    loadAdminStats();

});
