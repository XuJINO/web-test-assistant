document.querySelector('#booking-form').addEventListener('submit', event => {
  event.preventDefault();
  const message = document.querySelector('#message');
  if (!event.target.reportValidity()) {
    message.className = 'message error'; message.textContent = '请填写所有必填信息'; return;
  }
  message.className = 'message success';
  message.textContent = `预订成功，订单号：DEMO${Date.now().toString().slice(-8)}`;
});
