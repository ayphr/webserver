import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { Modal } from '../common';
import { PasskeyPromptModal } from './PasskeyPromptModal';

describe('PasskeyPromptModal', () => {
  test('passes setup and dismissal handlers to Modal and renders friendly errors', () => {
    const onSetup = async () => false;
    const onDismiss = () => {};
    const element = PasskeyPromptModal({
      isOpen: true,
      isBusy: false,
      error: 'Passkey prompt was cancelled.',
      onSetup,
      onDismiss,
    });

    expect(element.type).toBe(Modal);
    expect(element.props).toMatchObject({
      isOpen: true,
      onClose: onDismiss,
      onConfirm: onSetup,
      title: 'Add a passkey',
      confirmText: 'Set up passkey',
      cancelText: 'Not now',
      confirmDisabled: false,
      showCancel: true,
    });
    expect(element.props.children).toContainEqual(
      createElement('p', { className: 'auth-form__error-banner', role: 'alert' }, 'Passkey prompt was cancelled.'),
    );
  });

  test('disables setup while busy without hiding prompt content', () => {
    const element = PasskeyPromptModal({
      isOpen: true,
      isBusy: true,
      error: null,
      onSetup: () => undefined,
      onDismiss: () => {},
    });

    expect(element.props.confirmDisabled).toBe(true);
    expect(element.props.children[0].props.children).toContain('Sign in faster next time');
  });
});
