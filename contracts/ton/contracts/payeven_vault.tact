import "@stdlib/deploy";

message Withdraw {
    to: Address;
    amount: Int as coins;
}

message SetPaused {
    paused: Bool;
}

contract PayEvenVault with Deployable {
    owner: Address;
    paused: Bool;

    init(owner: Address) {
        self.owner = owner;
        self.paused = false;
    }

    receive() {
        // Accept incoming TON Testnet deposits
    }

    receive(msg: SetPaused) {
        require(sender() == self.owner, "Only vault owner can toggle pause");
        self.paused = msg.paused;
    }

    receive(msg: Withdraw) {
        require(sender() == self.owner, "Only vault owner can withdraw");
        require(!self.paused, "Vault is paused");
        require(msg.amount > 0, "Amount must be positive");
        send(SendParameters{
            to: msg.to,
            value: msg.amount,
            mode: SendPayGasSeparately,
            body: "PayEven Vault Withdrawal".asComment()
        });
    }

    get fun isPaused(): Bool {
        return self.paused;
    }

    get fun balance(): Int {
        return myBalance();
    }
}
