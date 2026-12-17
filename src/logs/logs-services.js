const xss = require('xss');

const logsServices = {
	getAllLogs(db) {
		return db.from('logs').select('*');
	},

	getByLogsId(db, id) {
		return logsServices.getAllLogs(db).where('logid', id).first();
	},

	addLogs(db, Logs) {
		return db
			.insert(Logs)
			.into('logs')
			.returning('*')
			.then(([ logs ]) => {
				return logs;
			});
	},

	serializeThings(things) {
		return things.map(this.serializeThing);
	},

	serializeThing(thing) {
		return {
			logId: thing.logid,
			actions: xss(thing.actions),
			user_name: xss(thing.user_name),
			productId: thing.productid,
			price: thing.price,
			quantity: thing.quantity,
			date_created: thing.date_created
		};
	}
};

module.exports = logsServices;
