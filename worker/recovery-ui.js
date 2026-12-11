      let recoveryAvailable = false;
      let recoveryMode = null;
      let recoveryToken = null;

      function renderRecoveryControls() {
        document.getElementById('account-forgot-password').hidden = !recoveryAvailable || accountMode !== 'login' || Boolean(account);
        const recovery = document.getElementById('profile-recovery-settings');
        recovery.hidden = !account;
        recovery.querySelector('form').hidden = !recoveryAvailable;
        const email = document.getElementById('profile-recovery-address');
        email.textContent = account?.recoveryEmail || tr('لسه مفيش إيميل استرداد.', 'No recovery email yet.');
        email.dir = account?.recoveryEmail ? 'ltr' : document.documentElement.dir;
        const verification = document.getElementById('profile-recovery-verification');
        verification.textContent = !recoveryAvailable
          ? tr('إرسال رسائل الاسترداد غير متاح حاليًا.', 'Recovery email delivery is currently unavailable.')
          : account?.recoveryEmailVerified
          ? tr('الإيميل مؤكّد وجاهز للاسترداد.', 'Email verified and ready for recovery.')
          : tr('أكّد الإيميل عشان تقدر تسترجع كلمة السر.', 'Verify your email to enable password recovery.');
      }

      async function submitRecoveryEmail(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const button = form.querySelector('button');
        if (!account || !recoveryAvailable || button.disabled) return;
        const status = document.getElementById('profile-recovery-status');
        const email = form.elements.email.value;
        const password = form.elements.password.value;
        form.elements.password.value = '';
        button.disabled = true;
        status.textContent = tr('جاري إرسال رابط التأكيد…', 'Sending confirmation link…');
        try {
          const result = await accountOperation('emailVerifyStart', { email, password });
          status.textContent = result.alreadyVerified ? tr('الإيميل ده مؤكّد بالفعل.', 'This email is already verified.') : tr('بعتنا رابط تأكيد للإيميل. الرابط صالح لمدة ٢٤ ساعة.', 'Confirmation link sent. It expires in 24 hours.');
        } catch (error) {
          status.textContent = error instanceof TypeError ? tr('تعذّر الاتصال. جرّب تاني.', 'Could not connect. Try again.') : error.message;
        } finally {
          button.disabled = false;
        }
      }

      function openRecoveryDialog(mode, token = null) {
        const dialog = document.getElementById('account-recovery-dialog');
        const form = document.getElementById('account-recovery-form');
        const button = document.getElementById('account-recovery-submit');
        const titles = { request: tr('نسيت كلمة السر؟', 'Forgot password?'), signup: tr('كمّل إنشاء الحساب', 'Finish creating your account'), verify: tr('تأكيد إيميل الحساب', 'Verify account email'), reset: tr('اختار كلمة سر جديدة', 'Choose a new password') };
        const labels = { request: tr('ابعت رابط الاسترجاع', 'Send reset link'), signup: tr('إنشاء الحساب', 'Create account'), verify: tr('أكّد الإيميل', 'Verify email'), reset: tr('احفظ كلمة السر الجديدة', 'Save new password') };
        recoveryMode = mode;
        recoveryToken = token;
        form.reset();
        document.getElementById('account-recovery-title').textContent = titles[mode];
        document.getElementById('account-recovery-status').textContent = '';
        button.textContent = labels[mode];
        button.disabled = false;
        for (const field of form.querySelectorAll('[data-recovery-mode]')) {
          field.hidden = field.dataset.recoveryMode !== mode;
          for (const input of field.querySelectorAll('input')) input.disabled = field.hidden;
        }
        if (!dialog.open) dialog.showModal();
      }

      function openForgotPassword() {
        if (recoveryAvailable && !account) openRecoveryDialog('request');
      }

      function initRecoveryLink(fragment) {
        document.getElementById('account-recovery-dialog').addEventListener('close', () => {
          recoveryMode = null;
          recoveryToken = null;
          document.getElementById('account-recovery-form').reset();
        });
        if (!fragment.has('account')) return false;
        const mode = fragment.get('account');
        const token = fragment.get('token');
        const address = new URL(location.href);
        address.hash = '';
        history.replaceState(history.state, '', address);
        if (!['signup', 'verify', 'reset'].includes(mode) || !/^[a-f0-9]{64}$/.test(token || '')) {
          openSetupModal('account');
          accountStatus('رابط الاسترجاع غير صالح.');
        } else openRecoveryDialog(mode, token);
        return true;
      }

      async function submitAccountRecovery(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const button = document.getElementById('account-recovery-submit');
        const status = document.getElementById('account-recovery-status');
        const dialog = document.getElementById('account-recovery-dialog');
        const mode = recoveryMode;
        const token = recoveryToken;
        if (!mode || button.disabled) return;
        let action;
        let fields;
        if (mode === 'request') {
          action = 'passwordResetRequest';
          fields = { email: form.elements.email.value, roomCode: roomInviteIsOpen() ? roomInviteCode() : null };
        } else if (mode === 'verify') {
          action = 'emailVerifyConfirm';
          fields = { token };
        } else if (mode === 'signup') {
          const password = form.elements.signupPassword.value;
          if (Array.from(password).length < 8) {
            status.textContent = t('newPasswordMinimum');
            return;
          }
          if (password !== form.elements.signupConfirmPassword.value) {
            status.textContent = tr('كلمتا السر مختلفتين.', 'Passwords do not match.');
            return;
          }
          action = 'registerFinish';
          fields = { token, username: form.elements.signupUsername.value, password };
          form.elements.signupPassword.value = '';
          form.elements.signupConfirmPassword.value = '';
        } else {
          const password = form.elements.password.value;
          if (Array.from(password).length < 8) {
            status.textContent = t('newPasswordMinimum');
            return;
          }
          if (password !== form.elements.confirmPassword.value) {
            status.textContent = tr('كلمتا السر مختلفتين.', 'Passwords do not match.');
            return;
          }
          action = 'passwordResetFinish';
          fields = { token, password };
          form.elements.password.value = '';
          form.elements.confirmPassword.value = '';
        }
        status.textContent = tr('جاري التنفيذ…', 'Working…');
        button.disabled = true;
        try {
          await accountOperation(action, fields);
          if (mode !== 'request') await refreshAccount(mode === 'signup');
          if (!dialog.open || recoveryMode !== mode || recoveryToken !== token) return;
          if (mode === 'request') {
            status.textContent = tr('لو الإيميل مربوط بحساب ومؤكّد، هيوصلك رابط تغيير كلمة السر.', 'If this verified email belongs to an account, you will receive a reset link.');
            return;
          }
          dialog.close();
          if (mode === 'signup' && account) {
            if (roomInviteCode()) await openRoomInvite();
            else openMyProfile();
            return;
          }
          if (mode === 'reset' && !account && roomInviteCode()) await openRoomInvite();
          else openSetupModal('account');
          if (mode === 'reset' && !account) openAccountForm('login');
          const messages = {
            signup: 'حسابك اتعمل. سجّل الدخول بالإيميل وكلمة السر.',
            verify: 'إيميل الحساب الجديد اتأكّد.',
            reset: 'كلمة السر اتغيّرت. سجّل الدخول بالكلمة الجديدة.'
          };
          accountStatus(messages[mode]);
        } catch (error) {
          if (dialog.open && recoveryMode === mode && recoveryToken === token) {
            status.textContent = error instanceof TypeError ? tr('تعذّر الاتصال. جرّب تاني.', 'Could not connect. Try again.') : error.message;
          }
        } finally {
          if (recoveryMode === mode && recoveryToken === token) button.disabled = false;
        }
      }
