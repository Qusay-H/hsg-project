const { Sequelize } = require("sequelize");
const path = require("path");

// سيقوم هذا الكود بإنشاء ملف قاعدة البيانات تلقائياً في نفس المجلد
const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: path.join(__dirname, 'database.sqlite'),
  logging: false
});

module.exports = sequelize;