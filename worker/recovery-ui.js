      let recoveryAvailable = false;
      let recoveryMode = null;
      let recoveryToken = null;

      function renderRecoveryControls() {
        document.getElementById('account-forgot-password').hidden = !recoveryAvailable || accountMode !== 'login' || Boolean(account);
        document.getElementById('profile-recovery-settings').hidden = !recoveryAvailable || !account;
        const email = document.getElementById('profile-recovery-address');
        email.textContent = account?.recoveryEmail || 'لسه مفيش إيميل مؤكّد.';
        email.dir = account?.recoveryEmail ? 'ltr' : 'rtl';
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
        status.textContent = 'جاري إرسال رابط التأكيد…';
        try {
          const result = await accountOperation('emailVerifyStart', { email, password });
          status.textContent = result.alreadyVerified ? 'الإيميل ده مؤكّد بالفعل.' : 'بعتنا رابط تأكيد للإيميل. الرابط صالح لمدة ٢٤ ساعة.';
        } catch (error) {
          status.textContent = error instanceof TypeError ? 'تعذّر الاتصال. جرّب تاني.' : error.message;
        } finally {
          button.disabled = false;
        }
      }

      function openRecoveryDialog(mode, token = null) {
        const dialog = document.getElementById('account-recovery-dialog');
        const form = document.getElementById('account-recovery-form');
        const button = document.getElementById('account-recovery-submit');
        const titles = { request: 'نسيت كلمة السر؟', signup: 'كمّل إنشاء الحساب', verify: 'تأكيد إيميل الحساب', reset: 'اختار كلمة سر جديدة' };
        const labels = { request: 'ابعت رابط الاسترجاع', signup: 'إنشاء الحساب', verify: 'أكّد الإيميل', reset: 'احفظ كلمة السر الجديدة' };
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
          if (password !== form.elements.signupConfirmPassword.value) {
            status.textContent = 'كلمتا السر مختلفتين.';
            return;
          }
          action = 'registerFinish';
          fields = { token, username: form.elements.signupUsername.value, password };
          form.elements.signupPassword.value = '';
          form.elements.signupConfirmPassword.value = '';
        } else {
          const password = form.elements.password.value;
          if (password !== form.elements.confirmPassword.value) {
            status.textContent = 'كلمتا السر مختلفتين.';
            return;
          }
          action = 'passwordResetFinish';
          fields = { token, password };
          form.elements.password.value = '';
          form.elements.confirmPassword.value = '';
        }
        status.textContent = 'جاري التنفيذ…';
        button.disabled = true;
        try {
          await accountOperation(action, fields);
          if (mode !== 'request') await refreshAccount(mode === 'signup');
          if (!dialog.open || recoveryMode !== mode || recoveryToken !== token) return;
          if (mode === 'request') {
            status.textContent = 'لو الإيميل مربوط بحساب ومؤكّد، هيوصلك رابط تغيير كلمة السر.';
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
            status.textContent = error instanceof TypeError ? 'تعذّر الاتصال. جرّب تاني.' : error.message;
          }
        } finally {
          if (recoveryMode === mode && recoveryToken === token) button.disabled = false;
        }
      }
