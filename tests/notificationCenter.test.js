'use strict';
/**
 * tests/notificationCenter.test.js
 *
 * Unit tests for the notification center:
 *   - notificationCreationSubscriber maps events to correct notification payloads
 *   - notificationController HTTP handlers return correct shapes
 */

jest.mock('../backend/src/utils/logger', () => {
  const mockLogger = {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    child: () => mockLogger,
  };
  return mockLogger;
});

const mockCreateNotification = jest.fn().mockResolvedValue({ _id: 'n1' });
const mockGetNotifications = jest.fn().mockResolvedValue({
  notifications: [
    {
      _id: 'n1',
      schoolId: 's1',
      type: 'payment.confirmed',
      severity: 'info',
      title: 'Payment Confirmed',
      message: 'Paid',
      read: false,
      createdAt: new Date(),
    },
  ],
  total: 1,
});
const mockMarkAsRead = jest.fn().mockResolvedValue(1);
const mockMarkAllAsRead = jest.fn().mockResolvedValue(3);
const mockGetUnreadCount = jest.fn().mockResolvedValue(5);

jest.mock('../backend/src/services/inAppNotificationService', () => ({
  createNotification: (...args) => mockCreateNotification(...args),
  getNotifications: (...args) => mockGetNotifications(...args),
  markAsRead: (...args) => mockMarkAsRead(...args),
  markAllAsRead: (...args) => mockMarkAllAsRead(...args),
  getUnreadCount: (...args) => mockGetUnreadCount(...args),
}));

// ── notificationCreationSubscriber ────────────────────────────────────────────

describe('notificationCreationSubscriber', () => {
  let paymentEvents;

  beforeAll(() => {
    paymentEvents = require('../backend/src/events/paymentEvents');
    const { registerNotificationSubscribers } = require('../backend/src/services/notificationCreationSubscriber');
    registerNotificationSubscribers();
  });

  afterEach(() => {
    mockCreateNotification.mockClear();
  });

  it('creates an info notification for a CONFIRMED payment', async () => {
    const payload = {
      schoolId: 'sch1',
      studentId: 'STU001',
      amount: '250',
      assetCode: 'XLM',
      status: 'CONFIRMED',
    };
    await paymentEvents.asyncEmit('payment.saved', payload);

    expect(mockCreateNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        schoolId: 'sch1',
        type: 'payment.confirmed',
        severity: 'info',
      })
    );
  });

  it('creates a warning notification for a FAILED payment', async () => {
    const payload = {
      schoolId: 'sch1',
      studentId: 'STU002',
      status: 'FAILED',
    };
    await paymentEvents.asyncEmit('payment.saved', payload);

    expect(mockCreateNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        schoolId: 'sch1',
        type: 'payment.failed',
        severity: 'warning',
      })
    );
  });

  it('skips PENDING payment status', async () => {
    const payload = { schoolId: 'sch1', studentId: 'STU003', status: 'PENDING' };
    await paymentEvents.asyncEmit('payment.saved', payload);
    expect(mockCreateNotification).not.toHaveBeenCalled();
  });

  it('skips events with no schoolId', async () => {
    const payload = { studentId: 'STU004', status: 'CONFIRMED' };
    await paymentEvents.asyncEmit('payment.saved', payload);
    expect(mockCreateNotification).not.toHaveBeenCalled();
  });

  it('creates a warning notification for dispute.created', async () => {
    const payload = { schoolId: 'sch1', studentId: 'STU005' };
    paymentEvents.emit('dispute.created', payload);
    await new Promise((r) => setTimeout(r, 20));

    expect(mockCreateNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        schoolId: 'sch1',
        type: 'dispute.created',
        severity: 'warning',
      })
    );
  });

  it('creates an info notification for dispute.updated', async () => {
    const payload = { schoolId: 'sch1', studentId: 'STU006', status: 'resolved' };
    paymentEvents.emit('dispute.updated', payload);
    await new Promise((r) => setTimeout(r, 20));

    expect(mockCreateNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        schoolId: 'sch1',
        type: 'dispute.updated',
        severity: 'info',
      })
    );
  });

  it('notification metadata does not include txHash or wallet addresses', async () => {
    const payload = {
      schoolId: 'sch1',
      studentId: 'STU007',
      amount: '100',
      assetCode: 'USDC',
      status: 'CONFIRMED',
      txHash: 'abc123secret',
      walletAddress: 'GSCHOOL...',
    };
    await paymentEvents.asyncEmit('payment.saved', payload);

    const call = mockCreateNotification.mock.calls[0][0];
    expect(call.metadata).not.toHaveProperty('txHash');
    expect(call.metadata).not.toHaveProperty('walletAddress');
  });
});

// ── streamNotificationEvents SSE handler ─────────────────────────────────────

describe('streamNotificationEvents', () => {
  let streamNotificationEventsHandler;
  const mockAddClient = jest.fn();
  const mockRemoveClient = jest.fn();

  beforeAll(() => {
    jest.mock('../backend/src/services/sseService', () => ({
      addClient: (...args) => mockAddClient(...args),
      removeClient: (...args) => mockRemoveClient(...args),
    }));

    ({ streamNotificationEvents: streamNotificationEventsHandler } =
      require('../backend/src/controllers/notificationController'));
  });

  afterEach(() => {
    mockAddClient.mockReset();
    mockRemoveClient.mockReset();
  });

  const makeSSERes = () => {
    const res = {
      setHeader: jest.fn(),
      flushHeaders: jest.fn(),
      write: jest.fn(),
      end: jest.fn(),
      on: jest.fn(),
    };
    return res;
  };

  const makeReq = (schoolId = 's1') => {
    const handlers = {};
    return {
      schoolId,
      on: jest.fn((event, cb) => { handlers[event] = cb; }),
      _trigger: (event) => handlers[event]?.(),
    };
  };

  it('sets SSE headers and flushes before registering the client', () => {
    mockAddClient.mockReturnValue(true);
    const req = makeReq();
    const res = makeSSERes();

    streamNotificationEventsHandler(req, res);

    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/event-stream');
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-cache');
    expect(res.setHeader).toHaveBeenCalledWith('Connection', 'keep-alive');
    expect(res.flushHeaders).toHaveBeenCalled();
    expect(mockAddClient).toHaveBeenCalledWith('s1', res);
  });

  it('writes an error event and ends the response when the connection cap is reached', () => {
    mockAddClient.mockReturnValue(false);
    const req = makeReq();
    const res = makeSSERes();

    streamNotificationEventsHandler(req, res);

    expect(res.write).toHaveBeenCalledWith(
      expect.stringContaining('too_many_connections')
    );
    expect(res.end).toHaveBeenCalled();
  });

  it('removes the client when the request closes', () => {
    mockAddClient.mockReturnValue(true);
    const req = makeReq();
    const res = makeSSERes();

    streamNotificationEventsHandler(req, res);
    req._trigger('close');

    expect(mockRemoveClient).toHaveBeenCalledWith('s1', res);
  });
});

// ── Stream-driven badge count changes ─────────────────────────────────────────
//
// These tests verify that inAppNotificationService.createNotification()
// emits a notification.created SSE event carrying the authoritative
// unreadCount so connected clients can update their badge without polling.

describe('stream-driven unread count (inAppNotificationService)', () => {
  let createNotificationFn;
  let mockSseEmit;

  beforeEach(() => {
    jest.resetModules();

    // Mock Notification model
    const mockNotificationDoc = {
      _id: 'n-stream-1',
      type: 'payment.confirmed',
      severity: 'info',
      title: 'Payment Confirmed',
      message: 'Paid',
      deepLink: null,
      read: false,
      createdAt: new Date(),
    };
    jest.mock('../backend/src/models/notificationModel', () => ({
      create: jest.fn().mockResolvedValue(mockNotificationDoc),
      countDocuments: jest.fn().mockResolvedValue(7),
    }));

    // Capture the SSE emit call
    mockSseEmit = jest.fn();
    jest.mock('../backend/src/services/sseService', () => ({
      emit: (...args) => mockSseEmit(...args),
      addClient: jest.fn().mockReturnValue(true),
      removeClient: jest.fn(),
    }));

    jest.mock('../backend/src/utils/logger', () => {
      const m = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
      m.child = () => m;
      return m;
    });

    ({ createNotification: createNotificationFn } =
      require('../backend/src/services/inAppNotificationService'));
  });

  it('emits a notification.created event carrying the server unreadCount', async () => {
    await createNotificationFn({
      schoolId: 'sch-stream',
      type: 'payment.confirmed',
      severity: 'info',
      title: 'Payment Confirmed',
      message: 'Your payment was confirmed.',
    });

    expect(mockSseEmit).toHaveBeenCalledWith(
      'sch-stream',
      'notification.created',
      expect.objectContaining({
        unreadCount: 7,
        notification: expect.objectContaining({
          type: 'payment.confirmed',
          read: false,
        }),
      })
    );
  });

  it('emits the updated unreadCount after a second notification is created', async () => {
    const Notification = require('../backend/src/models/notificationModel');
    // Simulate the count rising from 7 to 8 after the second notification.
    Notification.countDocuments
      .mockResolvedValueOnce(7)
      .mockResolvedValueOnce(8);

    await createNotificationFn({
      schoolId: 'sch-stream',
      type: 'payment.confirmed',
      severity: 'info',
      title: 'First',
      message: 'First payment confirmed.',
    });

    await createNotificationFn({
      schoolId: 'sch-stream',
      type: 'payment.confirmed',
      severity: 'info',
      title: 'Second',
      message: 'Second payment confirmed.',
    });

    const counts = mockSseEmit.mock.calls.map((c) => c[2].unreadCount);
    expect(counts).toEqual([7, 8]);
  });

  it('notification payload in the SSE event does not contain txHash or walletAddress', async () => {
    await createNotificationFn({
      schoolId: 'sch-stream',
      type: 'payment.confirmed',
      severity: 'info',
      title: 'Secure',
      message: 'No sensitive fields.',
      metadata: { studentId: 'STU001' },
    });

    const eventPayload = mockSseEmit.mock.calls[0][2];
    expect(eventPayload.notification).not.toHaveProperty('txHash');
    expect(eventPayload.notification).not.toHaveProperty('walletAddress');
  });

  it('still creates the notification even when SSE emit throws', async () => {
    mockSseEmit.mockImplementation(() => { throw new Error('Redis down'); });

    const result = await createNotificationFn({
      schoolId: 'sch-stream',
      type: 'payment.failed',
      severity: 'warning',
      title: 'Failed',
      message: 'Payment failed.',
    });

    // createNotification should resolve with the notification document
    // regardless of SSE delivery failures.
    expect(result).toMatchObject({ _id: 'n-stream-1', type: 'payment.confirmed' });
  });
});

// ── notificationController response shape ────────────────────────────────────

describe('notificationController', () => {
  let getNotificationsHandler;
  let markReadHandler;
  let markAllReadHandler;
  let getUnreadCountHandler;

  beforeAll(() => {
    ({
      getNotifications: getNotificationsHandler,
      markRead: markReadHandler,
      markAllRead: markAllReadHandler,
      getUnreadCount: getUnreadCountHandler,
    } = require('../backend/src/controllers/notificationController'));
  });

  const makeRes = () => {
    const res = {};
    res.json = jest.fn().mockReturnValue(res);
    res.status = jest.fn().mockReturnValue(res);
    return res;
  };

  it('GET /notifications returns notifications and unreadCount', async () => {
    const req = { schoolId: 's1', query: {} };
    const res = makeRes();
    await getNotificationsHandler(req, res, jest.fn());
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        notifications: expect.any(Array),
        unreadCount: 5,
        total: 1,
      })
    );
  });

  it('PATCH /notifications/read rejects empty array with 400', async () => {
    const req = { schoolId: 's1', body: { notificationIds: [] } };
    const res = makeRes();
    await markReadHandler(req, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('PATCH /notifications/read accepts valid ids and returns modified count', async () => {
    const req = { schoolId: 's1', body: { notificationIds: ['n1'] } };
    const res = makeRes();
    await markReadHandler(req, res, jest.fn());
    expect(res.json).toHaveBeenCalledWith({ modified: 1 });
  });

  it('POST /notifications/read-all returns modified count', async () => {
    const req = { schoolId: 's1' };
    const res = makeRes();
    await markAllReadHandler(req, res, jest.fn());
    expect(res.json).toHaveBeenCalledWith({ modified: 3 });
  });

  it('GET /notifications/unread-count returns unreadCount', async () => {
    const req = { schoolId: 's1' };
    const res = makeRes();
    await getUnreadCountHandler(req, res, jest.fn());
    expect(res.json).toHaveBeenCalledWith({ unreadCount: 5 });
  });
});
