#!/usr/bin/env node
/**
 * End-to-end smoke test against a running stack.
 *
 * Unit tests mock the data layer, so they cannot catch the failures that
 * actually take this system down: a service that will not boot, a wrong
 * connection string, a JWT secret that differs between services, a gateway
 * route that points nowhere. This drives one real order through every service
 * and asserts on what comes back.
 *
 *   node scripts/smoke-test.js [baseUrl]
 *
 * Defaults to http://localhost:3000. Exits non-zero on the first failure.
 */

const BASE = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const API = `${BASE}/api/v1`;

// Unique per run so repeated runs never collide on the email unique constraint.
const RUN = Date.now().toString(36);
const PASSWORD = 'SmokeTest123!';

let passed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`  PASS  ${name}${detail ? ` - ${detail}` : ''}`);
  } else {
    failures.push({ name, detail });
    console.log(`  FAIL  ${name}${detail ? ` - ${detail}` : ''}`);
  }
}

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* some endpoints return no body */
  }
  return { status: res.status, body: json };
}

/** Polls until the gateway answers, so CI does not race the containers. */
async function waitForStack(timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'no attempt made';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err.message;
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`Gateway never became healthy within ${timeoutMs}ms (last: ${lastError})`);
}

async function register(role, label) {
  const email = `smoke-${label}-${RUN}@quickbite.test`;
  const res = await api('/auth/register', {
    method: 'POST',
    body: { name: `Smoke ${label}`, email, password: PASSWORD, role },
  });
  if (res.status !== 201 && res.status !== 200) {
    throw new Error(`could not register ${label}: HTTP ${res.status} ${JSON.stringify(res.body)}`);
  }
  return { email, token: res.body.data.accessToken, userId: res.body.data.user.id };
}

async function main() {
  console.log(`Smoke testing ${BASE}\n`);

  console.log('Waiting for the gateway...');
  await waitForStack();

  // ─── every service is reachable through its own health endpoint ───
  console.log('\nService health');
  const gateway = await fetch(`${BASE}/health`).then((r) => r.json());
  check('gateway healthy', gateway.status === 'ok');
  // The gateway health payload lists the services it will route to; a typo in
  // one of those URLs is invisible until a request actually fails.
  check('gateway knows all five services', Object.keys(gateway.services || {}).length === 5,
    Object.keys(gateway.services || {}).join(', '));

  // ─── auth: user-service + postgres + redis + JWT signing ───
  console.log('\nAuthentication');
  const customer = await register('customer', 'customer');
  check('customer registered and got a token', !!customer.token);

  const owner = await register('restaurant_owner', 'owner');
  const driver = await register('driver', 'driver');
  check('all three roles can register', !!owner.token && !!driver.token);

  const login = await api('/auth/login', {
    method: 'POST',
    body: { email: customer.email, password: PASSWORD },
  });
  check('login returns a token pair', login.status === 200 && !!login.body.data.refreshToken);

  const badLogin = await api('/auth/login', {
    method: 'POST',
    body: { email: customer.email, password: 'wrong-password' },
  });
  check('a wrong password is rejected', badLogin.status === 401, `HTTP ${badLogin.status}`);

  // A token minted by user-service must verify in the other services, which
  // only holds if every service loaded the same JWT_SECRET.
  const profile = await api('/users/me', { token: customer.token });
  check('token verifies at the gateway and user-service', profile.status === 200);

  const noToken = await api('/users/me');
  check('a protected route refuses an anonymous request', noToken.status === 401);

  const forgedToken = `${customer.token.slice(0, -6)}AAAAAA`;
  const forged = await api('/users/me', { token: forgedToken });
  check('a tampered token is refused', forged.status === 401, `HTTP ${forged.status}`);

  // ─── restaurant-service + mongo + redis ───
  console.log('\nRestaurant and menu');
  const created = await api('/restaurants', {
    method: 'POST',
    token: owner.token,
    body: {
      name: `Smoke Diner ${RUN}`,
      cuisine: ['Test'],
      address: { street: '1 Smoke St', city: `SmokeCity${RUN}`, pincode: '000000' },
      deliveryFee: 25,
      minOrderAmount: 200,
    },
  });
  check('owner can create a restaurant', created.status === 201, `HTTP ${created.status}`);
  const restaurantId = created.body?.data?._id;

  const menuItem = await api(`/menus/${restaurantId}`, {
    method: 'POST',
    token: owner.token,
    body: { name: 'Smoke Burger', price: 150, category: 'Mains', isVeg: false },
  });
  check('owner can add a menu item', menuItem.status === 201, `HTTP ${menuItem.status}`);
  const menuItemId = menuItem.body?.data?._id;

  const publicMenu = await api(`/menus/${restaurantId}`);
  check('the menu is publicly readable', publicMenu.status === 200 && publicMenu.body.data.length === 1);

  // Cross-role authorization has to hold across a service boundary.
  const customerCreating = await api('/restaurants', {
    method: 'POST',
    token: customer.token,
    body: {
      name: 'Should Not Exist',
      cuisine: [],
      address: { street: 'x', city: 'y', pincode: '1' },
    },
  });
  check('a customer cannot create a restaurant', customerCreating.status === 403,
    `HTTP ${customerCreating.status}`);

  const listed = await api(`/restaurants?city=SmokeCity${RUN}`);
  check('the new restaurant appears in the city listing',
    listed.status === 200 && listed.body.data.data.some((r) => r._id === restaurantId));
  check('the listing is paginated', typeof listed.body.data.totalPages === 'number',
    `totalPages=${listed.body.data.totalPages}`);

  // ─── city scoping ───
  const cities = await api('/restaurants/cities');
  const smokeCity = cities.body?.data?.find((c) => c.name === `SmokeCity${RUN}`);
  check('the new city is offered in the location picker', smokeCity?.restaurantCount === 1,
    `${cities.body?.data?.length} cities`);
  // The city filter used to be a raw regex, so ".*" matched every restaurant.
  const hostile = await api(`/restaurants?city=${encodeURIComponent('.*')}&limit=50`);
  check('a regex in the city filter matches nothing', hostile.status === 200 && hostile.body.data.total === 0,
    `${hostile.body?.data?.total} results`);

  // ─── order-service: talks to restaurant-service over HTTP, postgres, kafka ───
  console.log('\nOrdering');
  const tooSmall = await api('/orders', {
    method: 'POST',
    token: customer.token,
    body: {
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
      deliveryAddress: { street: '2 Smoke St', city: `SmokeCity${RUN}`, pincode: '000000' },
    },
  });
  check('an order below the minimum is refused', tooSmall.status === 409, `HTTP ${tooSmall.status}`);

  const wrongCity = await api('/orders', {
    method: 'POST',
    token: customer.token,
    body: {
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
      deliveryAddress: { street: '2 Far St', city: 'SomewhereElse', pincode: '999999' },
    },
  });
  check('an order to another city is refused', wrongCity.status === 409, `HTTP ${wrongCity.status}`);

  const order = await api('/orders', {
    method: 'POST',
    token: customer.token,
    body: {
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
      deliveryAddress: { street: '2 Smoke St', city: `SmokeCity${RUN}`, pincode: '000000' },
      notes: 'smoke test order',
    },
  });
  check('a valid order is accepted', order.status === 201, `HTTP ${order.status}`);
  const orderId = order.body?.data?.id;
  // 2 x 150 + 25 delivery, priced from the menu rather than the request.
  check('the total is computed server-side', order.body?.data?.totalAmount === 325,
    `got ${order.body?.data?.totalAmount}`);

  const otherCustomer = await register('customer', 'intruder');
  const peek = await api(`/orders/${orderId}`, { token: otherCustomer.token });
  check('another customer cannot read the order', peek.status === 403, `HTTP ${peek.status}`);

  // ─── the full status lifecycle, across three roles ───
  console.log('\nOrder lifecycle');
  const skipAhead = await api(`/orders/${orderId}/status`, {
    method: 'PATCH',
    token: driver.token,
    body: { status: 'delivered' },
  });
  check('a stage cannot be skipped', skipAhead.status === 409, `HTTP ${skipAhead.status}`);

  for (const [status, token, who] of [
    ['confirmed', owner.token, 'owner'],
    ['preparing', owner.token, 'owner'],
    ['ready', owner.token, 'owner'],
    ['picked_up', driver.token, 'driver'],
    ['delivered', driver.token, 'driver'],
  ]) {
    const res = await api(`/orders/${orderId}/status`, {
      method: 'PATCH',
      token,
      body: { status },
    });
    check(`${who} advances the order to ${status}`, res.status === 200, `HTTP ${res.status}`);
  }

  const finalOrder = await api(`/orders/${orderId}`, { token: customer.token });
  check('the order reads back as delivered', finalOrder.body?.data?.status === 'delivered',
    finalOrder.body?.data?.status);

  // Cash is collected at the door: payment-service captures it on order.delivered,
  // and order-service mirrors that back onto the order.
  let cashCaptured = false;
  for (let attempt = 0; attempt < 15 && !cashCaptured; attempt++) {
    await new Promise((r) => setTimeout(r, 1000));
    const [p, o] = await Promise.all([
      api(`/payments/order/${orderId}`, { token: customer.token }),
      api(`/orders/${orderId}`, { token: customer.token }),
    ]);
    cashCaptured = p.body?.data?.status === 'captured' && o.body?.data?.payment_status === 'paid';
  }
  check('cash on delivery is marked collected once delivered', cashCaptured);

  // ─── payment-service: card payment, decline, retry, refund ───
  console.log('\nPayments');
  const cardOrder = await api('/orders', {
    method: 'POST',
    token: customer.token,
    body: {
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
      deliveryAddress: { street: '2 Smoke St', city: `SmokeCity${RUN}`, pincode: '000000' },
      paymentMethod: 'card',
    },
  });
  check('a card order is accepted', cardOrder.status === 201, `HTTP ${cardOrder.status}`);
  const cardOrderId = cardOrder.body?.data?.id;

  // The payment record is created from order.placed, so it can take a moment.
  let payment = null;
  for (let attempt = 0; attempt < 20 && !payment; attempt++) {
    const r = await api(`/payments/order/${cardOrderId}`, { token: customer.token });
    if (r.status === 200) payment = r.body.data;
    else await new Promise((res) => setTimeout(res, 500));
  }
  check('payment-service opened a payment for it', payment?.status === 'awaiting_payment',
    payment?.status ?? 'never created');
  check('the payment amount matches the order total', payment?.amount === 325, `${payment?.amount}`);

  const earlyConfirm = await api(`/orders/${cardOrderId}/status`, {
    method: 'PATCH',
    token: owner.token,
    body: { status: 'confirmed' },
  });
  check('the restaurant cannot accept an unpaid card order', earlyConfirm.status === 409,
    `HTTP ${earlyConfirm.status}`);

  const card = (number) => ({ method: 'card', card: { number, expiry: '12/35', cvv: '123' } });

  const realCard = await api(`/payments/order/${cardOrderId}/pay`, {
    method: 'POST',
    token: customer.token,
    body: card('4242 4242 4242 4242'),
  });
  check('a real card number is refused in test mode', realCard.status === 400, `HTTP ${realCard.status}`);

  const declined = await api(`/payments/order/${cardOrderId}/pay`, {
    method: 'POST',
    token: customer.token,
    body: card('4000 0000 0000 0002'),
  });
  check('a declining test card is declined', declined.status === 402 && declined.body?.data?.attempts === 1,
    `HTTP ${declined.status}, attempts ${declined.body?.data?.attempts}`);

  const paid = await api(`/payments/order/${cardOrderId}/pay`, {
    method: 'POST',
    token: customer.token,
    body: card('4111 1111 1111 1111'),
  });
  check('a retry with a good card is captured', paid.status === 200 && paid.body?.data?.status === 'captured',
    `HTTP ${paid.status}`);
  check('only the last four digits are returned', paid.body?.data?.cardLast4 === '1111' &&
    !JSON.stringify(paid.body).includes('4111111111111111'));

  const again = await api(`/payments/order/${cardOrderId}/pay`, {
    method: 'POST',
    token: customer.token,
    body: card('4111 1111 1111 1111'),
  });
  check('an already-paid order cannot be charged again', again.status === 409, `HTTP ${again.status}`);

  let mirroredPaid = false;
  for (let attempt = 0; attempt < 15 && !mirroredPaid; attempt++) {
    await new Promise((r) => setTimeout(r, 1000));
    const o = await api(`/orders/${cardOrderId}`, { token: customer.token });
    mirroredPaid = o.body?.data?.payment_status === 'paid';
  }
  check('order-service learned of the payment over Kafka', mirroredPaid);

  const confirmPaid = await api(`/orders/${cardOrderId}/status`, {
    method: 'PATCH',
    token: owner.token,
    body: { status: 'confirmed' },
  });
  check('the restaurant can accept it once paid', confirmPaid.status === 200, `HTTP ${confirmPaid.status}`);

  await api(`/orders/${cardOrderId}/status`, { method: 'PATCH', token: owner.token, body: { status: 'cancelled' } });
  let refunded = false;
  for (let attempt = 0; attempt < 15 && !refunded; attempt++) {
    await new Promise((r) => setTimeout(r, 1000));
    const [p, o] = await Promise.all([
      api(`/payments/order/${cardOrderId}`, { token: customer.token }),
      api(`/orders/${cardOrderId}`, { token: customer.token }),
    ]);
    refunded = p.body?.data?.status === 'refunded' && o.body?.data?.payment_status === 'refunded';
  }
  check('cancelling a paid order refunds it', refunded);

  const strangerPayment = await api(`/payments/order/${cardOrderId}`, { token: otherCustomer.token });
  check('another customer cannot see the payment', strangerPayment.status === 404,
    `HTTP ${strangerPayment.status}`);

  // ─── reviews: order-service writes, restaurant-service aggregates over kafka ───
  console.log('\nReviews and rating aggregation');
  const review = await api('/reviews', {
    method: 'POST',
    token: customer.token,
    body: { orderId, rating: 4, comment: 'Smoke test review' },
  });
  check('a delivered order can be reviewed', review.status === 201, `HTTP ${review.status}`);

  const duplicate = await api('/reviews', {
    method: 'POST',
    token: customer.token,
    body: { orderId, rating: 1 },
  });
  check('a second review on the same order is refused', duplicate.status === 409,
    `HTTP ${duplicate.status}`);

  const reviews = await api(`/reviews/restaurant/${restaurantId}`);
  check('the review is publicly listed',
    reviews.body?.data?.total === 1 && reviews.body?.data?.averageRating === 4,
    `total=${reviews.body?.data?.total} avg=${reviews.body?.data?.averageRating}`);

  // This is the whole event-driven path: order-service published
  // review.submitted, kafka carried it, restaurant-service folded it into the
  // running average and invalidated its cache.
  let aggregated = false;
  for (let attempt = 0; attempt < 15 && !aggregated; attempt++) {
    await new Promise((r) => setTimeout(r, 2000));
    const detail = await api(`/restaurants/${restaurantId}`);
    if (detail.body?.data?.ratingCount === 1 && detail.body?.data?.rating === 4) aggregated = true;
  }
  check('the rating reached restaurant-service over Kafka', aggregated);

  // ─── notification-service consumed the order events ───
  console.log('\nNotifications');
  const notifications = await api('/notifications', { token: customer.token });
  check('order updates produced notifications',
    notifications.status === 200 && notifications.body.data.total > 0,
    `${notifications.body?.data?.total} notification(s)`);

  // ─── logout revokes the refresh token ───
  console.log('\nSession revocation');
  const session = await api('/auth/login', {
    method: 'POST',
    body: { email: customer.email, password: PASSWORD },
  });
  const refreshToken = session.body.data.refreshToken;
  const beforeLogout = await api('/auth/refresh', { method: 'POST', body: { token: refreshToken } });
  check('the refresh token works before logout', beforeLogout.status === 200);

  await api('/auth/logout', { method: 'POST', token: session.body.data.accessToken });
  const afterLogout = await api('/auth/refresh', { method: 'POST', body: { token: refreshToken } });
  check('the refresh token is revoked by logout', afterLogout.status === 401,
    `HTTP ${afterLogout.status}`);

  // ─── cleanup ───
  // Run against a dev stack this would otherwise leave a stray restaurant in
  // the browse listing. The order and review rows stay behind deliberately:
  // they reference a restaurant that no longer exists, which is exactly the
  // state a real deletion produces and worth leaving visible.
  console.log('\nCleanup');
  const removed = await api(`/restaurants/${restaurantId}`, {
    method: 'DELETE',
    token: owner.token,
  });
  check('the test restaurant is removed', removed.status === 200, `HTTP ${removed.status}`);

  // ─── summary ───
  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log('\nFailures:');
    failures.forEach((f) => console.log(`  - ${f.name}${f.detail ? `: ${f.detail}` : ''}`));
    process.exit(1);
  }
  console.log('Smoke test passed.');
}

main().catch((err) => {
  console.error(`\nSmoke test aborted: ${err.message}`);
  process.exit(1);
});
