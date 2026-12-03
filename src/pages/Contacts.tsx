import { useNavigate } from 'react-router-dom';
import ContactsList from '@/components/ContactsList';

// Thin wrapper. The other agent may restructure ContactsList to be standalone;
// if `onBack`/`onEditContact` props are removed, delete them here.
const Contacts = () => {
  const navigate = useNavigate();
  return (
    <ContactsList
      onBack={() => navigate('/')}
      onEditContact={() => {
        /* edit flow lives inside ContactsList's own sheet today */
      }}
    />
  );
};

export default Contacts;
