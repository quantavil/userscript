import { expect, test } from 'vite-plus/test';
import { findCode } from './code';

test('finds announced one-time codes', () => {
  expect(findCode('Your OTP Code - 4821 is valid for 10 minutes')).toBe('4821');
  expect(findCode('482913 is your Acme verification code')).toBe('482913');
  expect(findCode('Sign-in - Your security code: 123-456.')).toBe('123456');
  expect(findCode('The verification code is:552301 It will be valid for 5 minutes')).toBe('552301');
  expect(findCode('Sign in - paste the code below into the website. 90817263')).toBe('90817263');
  const far = 'Verification Code - Enter the verification code to finish the process. ';
  expect(findCode(`${far}Your account. Enter this code to finish: 731904.`)).toBe('731904');
});

test('ignores numbers that are not codes', () => {
  expect(findCode('Invoice 482913 attached')).toBeNull();
  expect(findCode('Your verification code expires in 2026')).toBeNull();
  expect(findCode('OTP for payment of ₹1500 at 10:30 on 12/12')).toBeNull();
  expect(findCode('Use promo code SAVE2000 for 5000 off')).toBeNull();
  expect(findCode('Passcode for order #99887, call 98765 43210')).toBeNull();
});
