document.querySelector('#login-form').addEventListener('submit', event => {
  event.preventDefault();
  const username = document.querySelector('#username').value;
  const password = document.querySelector('#password').value;
  const message = document.querySelector('#message');
  if (username === 'student' && password === 'test123456') {
    message.className = 'message success'; message.textContent = '登录成功，欢迎回来！';
  } else {
    message.className = 'message error'; message.textContent = '用户名或密码错误，请重试';
  }
});
