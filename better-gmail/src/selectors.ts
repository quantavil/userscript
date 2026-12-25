// Gmail's DOM is not a public API. Keep site-specific selectors here.
export const selectors = {
  row: 'tr.zA',
  messageBody: '.a3s',
  subject: '.bog',
  snippet: '.y2',
  visibleSender: '.yW [email]',
  unreadSender: '.zF',
  senderContainer: '.yW',
  thread: '[role="main"]',
  // Gmail keeps previously opened threads in the DOM, hidden and without role="main".
  threadSubject: '[role="main"] h2.hP',
  threadHeader: '.V8djrc',
  threadActions: '.bHJ',
  message: '.adn',
  messageSender: '.gD',
  messageEmail: '.go',
  messageDate: '.g3',
  messageRecipient: '.hb [email]',
  attachment: '[download_url]',
} as const;
