import Button from "./Button";
import Sheet from "./Sheet";

interface Props {
  open: boolean;
  title: string;
  message: string;
  action: string;
  onClose: () => void;
  onConfirm: () => void;
}

export default function ConfirmActionSheet({ open, title, message, action, onClose, onConfirm }: Props) {
  return (
    <Sheet open={open} title={title} onClose={onClose}>
      <p className="lm-confirm-copy">{message}</p>
      <div className="lm-confirm-actions">
        <Button type="button" variant="secondary" onClick={onClose}>取消</Button>
        <Button type="button" variant="danger" onClick={onConfirm}>{action}</Button>
      </div>
    </Sheet>
  );
}
